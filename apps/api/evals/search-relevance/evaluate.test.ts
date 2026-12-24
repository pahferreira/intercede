import { expect, test } from "bun:test";
import type { Embed, Translate } from "../../src/intercession";
import { testDatabase } from "../../test/database";
import { evaluateSearchRelevance } from "./evaluate";

const axisOf: Record<string, number> = {
	"For my brother's new job": 0,
	"a new job": 0,
	"Pela saúde da minha mãe": 1,
	"Pela cura da minha avó": 2,
	"saúde da família": 2,
	"Translated: Pela cura da minha avó": 3,
	"a grandmother's healing": 3,
};

const embedsByTopic: Embed = async (text) => {
	return {
		ok: true,
		value: Array.from({ length: 512 }, (_, index) =>
			index === axisOf[text] ? 1 : 0,
		),
	};
};

const translates: Translate = async (text) => {
	return { ok: true, value: `Translated: ${text}` };
};

test("scores recall@5 for each Entry, each Language and overall, reaching pt Intentions through their Translation", async () => {
	const report = await evaluateSearchRelevance(
		{ database: testDatabase(), embed: embedsByTopic, translate: translates },
		{
			catalog: [
				{
					key: "brother-job",
					language: "en",
					text: "For my brother's new job",
				},
				{
					key: "mother-health",
					language: "pt",
					text: "Pela saúde da minha mãe",
				},
				{
					key: "grandma-healing",
					language: "pt",
					text: "Pela cura da minha avó",
				},
			],
			entries: [
				{ text: "a new job", language: "en", relevant: ["brother-job"] },
				{
					text: "a grandmother's healing",
					language: "en",
					relevant: ["grandma-healing"],
				},
				{
					text: "saúde da família",
					language: "pt",
					relevant: ["mother-health", "grandma-healing"],
				},
			],
		},
	);

	expect(report.entries).toEqual([
		{ text: "a new job", language: "en", recall: 1, ranked: ["brother-job"] },
		{
			text: "a grandmother's healing",
			language: "en",
			recall: 1,
			ranked: ["grandma-healing"],
		},
		{
			text: "saúde da família",
			language: "pt",
			recall: 0.5,
			ranked: ["grandma-healing"],
		},
	]);
	expect(report.recall).toEqual({ en: 1, pt: 0.5, overall: 5 / 6 });
});
