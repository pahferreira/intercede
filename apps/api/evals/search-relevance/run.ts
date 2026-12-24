import {
	createNovaTranslator,
	createTitanEmbedder,
} from "../../src/intercession";
import {
	beginTestTransaction,
	connectTestDatabase,
	disconnectTestDatabase,
	testDatabase,
} from "../../test/database";
import { readBaseBaseline, readCiSettings, writeDidNotRunComment } from "../ci";
import { catalog } from "./catalog";
import {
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
const ciSettings = readCiSettings();
const ci = ciSettings !== null;

const committed =
	!update && (await baselineFile.exists())
		? parseBaseline(await baselineFile.text())
		: null;
const base = ciSettings
	? await readBaseBaseline(
			evalDirectory,
			ciSettings.EVAL_BASE_SHA,
			parseBaseBaseline,
		)
	: committed;

const percent = (recall: number) => `${(recall * 100).toFixed(0)}%`.padStart(4);

const evaluateOnce = async () => {
	const rollback = await beginTestTransaction();
	try {
		return await evaluateSearchRelevance(
			{
				database: testDatabase(),
				embed: createTitanEmbedder(),
				translate: createNovaTranslator(),
			},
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
			await writeDidNotRunComment(
				ciSettings,
				"Search relevance",
				`The eval failed twice and did not run: ${error}`,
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
