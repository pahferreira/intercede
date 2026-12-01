import { createTitanEmbedder } from "../../src/intercession";
import {
	beginTestTransaction,
	connectTestDatabase,
	disconnectTestDatabase,
	testDatabase,
} from "../../test/database";
import { catalog } from "./catalog";
import {
	buildBaseline,
	compareWithBaseline,
	fingerprintEvalSet,
	parseBaseline,
	recallTable,
} from "./compare";
import { entries } from "./entries";
import { evaluateSearchRelevance } from "./evaluate";

const baselineFile = Bun.file(new URL("baseline.json", import.meta.url));
const update = process.argv.includes("--update");

const committed =
	!update && (await baselineFile.exists())
		? parseBaseline(await baselineFile.text())
		: null;

const percent = (recall: number) => `${(recall * 100).toFixed(0)}%`.padStart(4);

await connectTestDatabase();
const rollback = await beginTestTransaction();
try {
	const report = await evaluateSearchRelevance(
		{ database: testDatabase(), embed: createTitanEmbedder() },
		{ catalog, entries },
	);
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
		const { text } = compareWithBaseline({
			head,
			committed,
			base: committed,
			mixedChange: false,
			acceptRegression: false,
		});
		console.log(`\n${text}`);
	}
} finally {
	await rollback();
	await disconnectTestDatabase();
}
