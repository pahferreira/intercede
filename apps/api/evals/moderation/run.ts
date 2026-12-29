import {
	createAnthropicModerator,
	createNovaModerator,
	type Moderate,
	type ModerationVerdict,
	type RejectionReason,
} from "../../src/intentions";
import type { Analytics } from "../../src/platform/analytics-port";
import { readBaseBaseline, readCiSettings, writeDidNotRunComment } from "../ci";
import {
	buildBaseline,
	compareWithBaseline,
	fingerprintLabelledSet,
	type JudgedText,
	parseBaseBaseline,
	parseBaseline,
	reasonsSeen,
	scoreTables,
	stableReasons,
	textKey,
} from "./compare";
import { type LabelledText, labelledTexts } from "./labelled-texts";
import { sameReasons } from "./score";

const moderators = {
	nova: createNovaModerator,
	anthropic: createAnthropicModerator,
};

const productionModerator: keyof typeof moderators = "nova";

const evalDirectory = import.meta.dir;
const baselineFile = Bun.file(new URL("baseline.json", import.meta.url));
const update = process.argv.includes("--update");
const ciSettings = readCiSettings();
const moderatorName =
	process.argv.slice(2).find((argument) => !argument.startsWith("--")) ??
	productionModerator;
if (!(moderatorName in moderators)) {
	console.error(
		`Unknown moderator "${moderatorName}". Use one of: ${Object.keys(moderators).join(", ")}.`,
	);
	process.exit(1);
}
if (update && moderatorName !== productionModerator) {
	console.error(
		`The baseline records the ${productionModerator} moderator; --update refuses ${moderatorName}.`,
	);
	process.exit(1);
}
if (ciSettings && (update || moderatorName !== productionModerator)) {
	console.error(
		`--ci runs the ${productionModerator} moderator without --update.`,
	);
	process.exit(1);
}
const base = ciSettings
	? await readBaseBaseline(
			evalDirectory,
			ciSettings.EVAL_BASE_SHA,
			parseBaseBaseline,
		)
	: null;
const moderate: Moderate =
	moderators[moderatorName as keyof typeof moderators]();

const exceptions: unknown[] = [];
const analytics: Analytics = {
	captureException: (error) => {
		exceptions.push(error);
	},
	captureLlmGeneration: () => {},
	shutdown: async () => {},
};

const concurrency = 4;
const runsPerText = 3;

type VerdictsByText = Map<LabelledText, ModerationVerdict[]>;

const addVerdicts = (
	verdicts: VerdictsByText,
	labelled: LabelledText,
	added: ModerationVerdict[],
) => {
	verdicts.set(labelled, [...(verdicts.get(labelled) ?? []), ...added]);
};

const moderateAll = async (pendingRuns: LabelledText[]) => {
	const queue = [...pendingRuns];
	const verdicts: VerdictsByText = new Map();
	const unavailable: LabelledText[] = [];
	const work = async () => {
		for (let labelled = queue.shift(); labelled; labelled = queue.shift()) {
			const result = await moderate(labelled.text, analytics);
			if (result.ok) {
				addVerdicts(verdicts, labelled, [result.value]);
			} else {
				unavailable.push(labelled);
			}
		}
	};
	await Promise.all(Array.from({ length: concurrency }, work));
	return { verdicts, unavailable };
};

const moderateWithRetry = async () => {
	const everyRun = labelledTexts.flatMap((labelled) =>
		Array.from({ length: runsPerText }, () => labelled),
	);
	const first = await moderateAll(everyRun);
	if (!ciSettings || first.unavailable.length === 0) return first;
	console.log(
		`Moderation was unavailable for ${first.unavailable.length} runs, retrying them once…\n`,
	);
	const retry = await moderateAll(first.unavailable);
	for (const [labelled, verdicts] of retry.verdicts) {
		addVerdicts(first.verdicts, labelled, verdicts);
	}
	return { verdicts: first.verdicts, unavailable: retry.unavailable };
};

console.log(
	`Moderating ${labelledTexts.length} labelled texts ${runsPerText} times each with ${moderatorName}…\n`,
);
const moderated = await moderateWithRetry();
const unavailable = labelledTexts.filter((labelled) =>
	moderated.unavailable.includes(labelled),
);
const judged: JudgedText[] = labelledTexts.flatMap((labelled) => {
	const verdicts = moderated.verdicts.get(labelled) ?? [];
	return verdicts.length === runsPerText && !unavailable.includes(labelled)
		? [{ labelled, verdicts }]
		: [];
});

console.log(`Scored ${judged.length} of ${labelledTexts.length}.\n`);
if (judged.length === 0) {
	console.error("Moderation was unavailable for every labelled text.");
	for (const error of exceptions) console.error(error);
	if (ciSettings)
		await writeDidNotRunComment(
			ciSettings,
			"Moderation",
			"Moderation was unavailable for every labelled text, so the eval did not run.",
		);
	process.exit(1);
}

const head = buildBaseline({
	moderator: moderatorName,
	fingerprint: fingerprintLabelledSet(labelledTexts),
	judged,
});

const judgedResults = judged.map(({ labelled }) => ({
	labelled,
	result: head.texts[textKey(labelled)],
}));
const bracketed = (reasons: RejectionReason[]) => `[${reasons.join(", ")}]`;

const mismatches = judgedResults.flatMap(({ labelled, result }) => {
	const reasons = stableReasons(result);
	return reasons && !sameReasons(labelled.reasons, reasons)
		? [{ labelled, reasons }]
		: [];
});
if (mismatches.length > 0) {
	console.log(`${mismatches.length} mismatched verdicts:`);
	for (const { labelled, reasons } of mismatches) {
		console.log(
			`- [${labelled.language}] labelled ${bracketed(labelled.reasons)}, flagged ${bracketed(reasons)}: ${labelled.text}`,
		);
	}
	console.log();
}

const unstable = judgedResults.flatMap(({ labelled, result }) => {
	return result && !stableReasons(result) ? [{ labelled, result }] : [];
});
if (unstable.length > 0) {
	console.log(
		`${unstable.length} unstable texts, left out of the scores and the baseline check:`,
	);
	for (const { labelled, result } of unstable) {
		console.log(
			`- [${labelled.language}] labelled ${bracketed(labelled.reasons)}, flagged ${reasonsSeen(result).map(bracketed).join(" ")}: ${labelled.text}`,
		);
	}
	console.log();
}

if (unavailable.length > 0) {
	console.log(
		`Moderation was unavailable for ${unavailable.length} labelled texts; they are left out of the scores:`,
	);
	for (const labelled of unavailable) {
		console.log(`- [${labelled.language}] ${labelled.text}`);
	}
	console.log();
	for (const error of exceptions) console.error(error);
	process.exitCode = 1;
}

if (update) {
	if (unavailable.length > 0) {
		console.error("The run is incomplete; --update refuses to write it.");
	} else {
		await Bun.write(baselineFile, `${JSON.stringify(head, null, "\t")}\n`);
		console.log(scoreTables(head.scores, null));
		console.log(`\nWrote the baseline to ${baselineFile.name}.`);
	}
} else if (moderatorName !== productionModerator) {
	console.log(scoreTables(head.scores, null));
	console.log(
		`\nThe baseline records the ${productionModerator} moderator; comparison skipped.`,
	);
} else {
	const committed = (await baselineFile.exists())
		? parseBaseline(await baselineFile.text())
		: null;
	const { failed, text } = compareWithBaseline({
		head,
		committed,
		base: ciSettings ? base : committed,
		labelledSet: labelledTexts,
		unavailable: unavailable.length,
		mixedChange: ciSettings?.EVAL_MIXED_CHANGE ?? false,
		acceptRegression: ciSettings?.EVAL_ACCEPT_REGRESSION ?? false,
	});
	console.log(text);
	if (ciSettings) {
		await Bun.write(ciSettings.EVAL_COMMENT_FILE, text);
		if (failed) process.exitCode = 1;
	}
}
