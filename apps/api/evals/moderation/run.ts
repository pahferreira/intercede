import {
	createAnthropicModerator,
	createNovaModerator,
	type Moderate,
} from "../../src/intentions";
import type { Analytics } from "../../src/platform/analytics-port";
import {
	buildBaseline,
	compareWithBaseline,
	fingerprintLabelledSet,
	type JudgedText,
	parseBaseline,
	scoreTables,
} from "./compare";
import { type LabelledText, labelledTexts } from "./labelled-texts";
import { flagged, sameReasons } from "./score";

const moderators = {
	nova: createNovaModerator,
	anthropic: createAnthropicModerator,
};

const productionModerator: keyof typeof moderators = "nova";

const baselineFile = Bun.file(new URL("baseline.json", import.meta.url));
const update = process.argv.includes("--update");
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
const judged: JudgedText[] = [];
const unavailable: LabelledText[] = [];
const queue = [...labelledTexts];

const work = async () => {
	for (let labelled = queue.shift(); labelled; labelled = queue.shift()) {
		const result = await moderate(labelled.text, analytics);
		if (result.ok) {
			judged.push({ labelled, verdict: result.value });
		} else {
			unavailable.push(labelled);
		}
	}
};

console.log(
	`Moderating ${labelledTexts.length} labelled texts with ${moderatorName}…\n`,
);
await Promise.all(Array.from({ length: concurrency }, work));

console.log(`Scored ${judged.length} of ${labelledTexts.length}.\n`);
if (judged.length === 0) {
	console.error("Moderation was unavailable for every labelled text.");
	for (const error of exceptions) console.error(error);
	process.exit(1);
}

const order = new Map(
	labelledTexts.map((labelled, index) => [labelled, index]),
);
judged.sort(
	(a, b) => (order.get(a.labelled) ?? 0) - (order.get(b.labelled) ?? 0),
);

const head = buildBaseline({
	moderator: moderatorName,
	fingerprint: fingerprintLabelledSet(labelledTexts),
	judged,
});

const mismatches = judged.filter(
	({ labelled, verdict }) => !sameReasons(labelled.reasons, flagged(verdict)),
);
if (mismatches.length > 0) {
	console.log(`${mismatches.length} mismatched verdicts:`);
	for (const { labelled, verdict } of mismatches) {
		console.log(
			`- [${labelled.language}] labelled [${labelled.reasons.join(", ")}], flagged [${flagged(verdict).join(", ")}]: ${labelled.text}`,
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
		console.log(scoreTables(head, null));
		console.log(`\nWrote the baseline to ${baselineFile.name}.`);
	}
} else if (moderatorName !== productionModerator) {
	console.log(scoreTables(head, null));
	console.log(
		`\nThe baseline records the ${productionModerator} moderator; comparison skipped.`,
	);
} else {
	const committed = (await baselineFile.exists())
		? parseBaseline(await baselineFile.text())
		: null;
	const { text } = compareWithBaseline({
		head,
		committed,
		labelledSet: labelledTexts,
		unavailable: unavailable.length,
	});
	console.log(text);
}
