import { $ } from "bun";
import { z } from "zod";
import { createTitanEmbedder } from "../../src/intercession";
import {
	beginTestTransaction,
	connectTestDatabase,
	disconnectTestDatabase,
	testDatabase,
} from "../../test/database";
import { catalog } from "./catalog";
import {
	type Baseline,
	buildBaseline,
	compareWithBaseline,
	fingerprintEvalSet,
	parseBaseBaseline,
	parseBaseline,
	recallTable,
} from "./compare";
import { entries } from "./entries";
import { evaluateSearchRelevance } from "./evaluate";

const evalDirectory = import.meta.dir;
const baselineFile = Bun.file(new URL("baseline.json", import.meta.url));
const update = process.argv.includes("--update");
const ci = process.argv.includes("--ci");

const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const ciSettingsSchema = z.object({
	EVAL_BASE_SHA: z.string().regex(/^[0-9a-f]{40}$/),
	EVAL_MIXED_CHANGE: flag,
	EVAL_ACCEPT_REGRESSION: flag,
	EVAL_COMMENT_FILE: z.string().min(1),
});

const ciSettings = ci ? ciSettingsSchema.parse(process.env) : null;

const readBaseBaseline = async (sha: string): Promise<Baseline | null> => {
	await $`git cat-file -e ${`${sha}^{commit}`}`.cwd(evalDirectory).quiet();
	const shown = await $`git show ${`${sha}:./baseline.json`}`
		.cwd(evalDirectory)
		.nothrow()
		.quiet();
	if (shown.exitCode !== 0) return null;
	const parsed = parseBaseBaseline(shown.text());
	if (!parsed)
		console.error("The base baseline is unreadable, checking freshness only.");
	return parsed;
};

const committed =
	!update && (await baselineFile.exists())
		? parseBaseline(await baselineFile.text())
		: null;
const base = ciSettings
	? await readBaseBaseline(ciSettings.EVAL_BASE_SHA)
	: committed;

const percent = (recall: number) => `${(recall * 100).toFixed(0)}%`.padStart(4);

const evaluateOnce = async () => {
	const rollback = await beginTestTransaction();
	try {
		return await evaluateSearchRelevance(
			{ database: testDatabase(), embed: createTitanEmbedder() },
			{ catalog, entries },
		);
	} finally {
		await rollback();
	}
};

const evaluate = async () => {
	if (!ci) return evaluateOnce();
	try {
		return await evaluateOnce();
	} catch (error) {
		console.error(`The eval failed, retrying once: ${error}`);
		return evaluateOnce();
	}
};

await connectTestDatabase();
try {
	const report = await evaluate().catch(async (error) => {
		if (ciSettings)
			await Bun.write(
				ciSettings.EVAL_COMMENT_FILE,
				`### Search relevance\n\nThe eval failed twice and did not run: ${error}\n`,
			);
		throw error;
	});
	for (const { text, language, recall, ranked } of report.entries) {
		console.log(`${percent(recall)}  ${language}  ${text}`);
		if (recall < 1)
			console.log(`            ranked: ${ranked.join(", ") || "nothing"}`);
	}

	const head = buildBaseline(report, fingerprintEvalSet({ catalog, entries }));
	if (update) {
		await Bun.write(baselineFile, `${JSON.stringify(head, null, "\t")}\n`);
		console.log(`\n${recallTable(head, null)}`);
		console.log(`\nWrote the baseline to ${baselineFile.name}.`);
	} else {
		const { verdict, text } = compareWithBaseline({
			head,
			committed,
			base,
			mixedChange: ciSettings?.EVAL_MIXED_CHANGE ?? false,
			acceptRegression: ciSettings?.EVAL_ACCEPT_REGRESSION ?? false,
		});
		console.log(`\n${text}`);
		if (ciSettings) {
			await Bun.write(ciSettings.EVAL_COMMENT_FILE, text);
			if (verdict.failed) process.exitCode = 1;
		}
	}
} finally {
	await disconnectTestDatabase();
}
