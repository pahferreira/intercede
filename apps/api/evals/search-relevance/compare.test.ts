import { describe, expect, test } from "bun:test";
import {
	type Baseline,
	buildBaseline,
	type ComparisonInput,
	compareWithBaseline,
	type EntryResult,
	fingerprintEvalSet,
	GateStatus,
	parseBaseBaseline,
	parseBaseline,
} from "./compare";
import type { CatalogIntention, EvalEntry } from "./evaluate";

const catalog: CatalogIntention[] = [
	{ key: "en-job", language: "en", text: "For my brother's new job" },
	{ key: "en-debt", language: "en", text: "We are drowning in debt" },
	{ key: "pt-saude", language: "pt", text: "Pela saúde da minha mãe" },
];

const entries: EvalEntry[] = [
	{ text: "a new job", language: "en", relevant: ["en-job"] },
	{ text: "money trouble", language: "en", relevant: ["en-debt", "en-job"] },
	{ text: "saúde", language: "pt", relevant: ["pt-saude"] },
];

const fingerprint = fingerprintEvalSet({ catalog, entries });

const baseline: Baseline = buildBaseline(
	{
		entries: [
			{ text: "a new job", language: "en", recall: 1, ranked: ["en-job"] },
			{
				text: "money trouble",
				language: "en",
				recall: 0.5,
				ranked: ["en-debt", "pt-saude"],
			},
			{ text: "saúde", language: "pt", recall: 1, ranked: ["pt-saude"] },
		],
		recall: { en: 0.75, pt: 1, overall: 5 / 6 },
	},
	fingerprint,
);

const local = (head: Baseline): ComparisonInput => {
	return {
		head,
		committed: baseline,
		base: baseline,
		mixedChange: false,
		acceptRegression: false,
	};
};

const withEntry = (
	from: Baseline,
	key: string,
	score: EntryResult,
	recall: Baseline["recall"],
): Baseline => {
	return { ...from, entries: { ...from.entries, [key]: score }, recall };
};

const enDropped = withEntry(
	baseline,
	"en: money trouble",
	{ recall: 0, ranked: ["pt-saude"] },
	{ en: 0.5, pt: 1, overall: 2 / 3 },
);

const enImproved = withEntry(
	baseline,
	"en: money trouble",
	{ recall: 1, ranked: ["en-debt", "en-job"] },
	{ en: 1, pt: 1, overall: 1 },
);

describe("buildBaseline", () => {
	test("keys each Entry's recall and ranked Intentions by Language and text", () => {
		expect(baseline).toEqual({
			fingerprint,
			recall: { pt: 1, en: 0.75, overall: 5 / 6 },
			entries: {
				"en: a new job": { recall: 1, ranked: ["en-job"] },
				"en: money trouble": { recall: 0.5, ranked: ["en-debt", "pt-saude"] },
				"pt: saúde": { recall: 1, ranked: ["pt-saude"] },
			},
		});
	});

	test("rejects two Entries with the same Language and text", () => {
		const entry = { text: "a new job", language: "en" as const, recall: 1 };
		expect(() =>
			buildBaseline(
				{
					entries: [
						{ ...entry, ranked: ["en-job"] },
						{ ...entry, ranked: [] },
					],
					recall: { en: 1, pt: 1, overall: 1 },
				},
				fingerprint,
			),
		).toThrow("Duplicate eval Entry: en: a new job");
	});
});

describe("parseBaseline", () => {
	test("reads a baseline written as JSON", () => {
		expect(parseBaseline(JSON.stringify(baseline))).toEqual(baseline);
	});

	test("rejects a baseline left with merge conflict markers", () => {
		expect(() => parseBaseline("<<<<<<< HEAD\n{}")).toThrow();
	});

	test("rejects a baseline missing a scope's recall", () => {
		const { overall: _, ...recall } = baseline.recall;
		expect(() =>
			parseBaseline(JSON.stringify({ ...baseline, recall })),
		).toThrow();
	});
});

describe("parseBaseBaseline", () => {
	test("reads a base baseline written as JSON", () => {
		expect(parseBaseBaseline(JSON.stringify(baseline))).toEqual(baseline);
	});

	test("treats a base baseline in another format as missing", () => {
		const { overall: _, ...recall } = baseline.recall;
		expect(parseBaseBaseline(JSON.stringify({ ...baseline, recall }))).toBe(
			null,
		);
	});

	test("treats a base baseline that isn't JSON as missing", () => {
		expect(parseBaseBaseline("<<<<<<< HEAD\n{}")).toBe(null);
	});
});

describe("fingerprintEvalSet", () => {
	test("is the same for an identical eval set", () => {
		expect(
			fingerprintEvalSet({
				catalog: catalog.map((intention) => ({ ...intention })),
				entries: entries.map((entry) => ({ ...entry })),
			}),
		).toBe(fingerprint);
	});

	test("changes when an Entry changes", () => {
		expect(
			fingerprintEvalSet({
				catalog,
				entries: [
					...entries.slice(0, 2),
					{ text: "saúde!", language: "pt", relevant: ["pt-saude"] },
				],
			}),
		).not.toBe(fingerprint);
	});

	test("changes when a Catalog Intention changes", () => {
		expect(
			fingerprintEvalSet({
				catalog: [
					{ key: "en-job", language: "en", text: "For my sister's job" },
					...catalog.slice(1),
				],
				entries,
			}),
		).not.toBe(fingerprint);
	});
});

describe("freshness", () => {
	test("is fresh when the run equals the committed baseline", () => {
		const { verdict, text } = compareWithBaseline(local(baseline));

		expect(verdict.freshness).toBe("fresh");
		expect(text).toContain("Baseline: fresh");
	});

	test("is stale when the run differs from the committed baseline", () => {
		const { verdict, text } = compareWithBaseline(local(enImproved));

		expect(verdict.freshness).toBe("stale");
		expect(verdict.failed).toBe(true);
		expect(text).toContain(
			"Baseline: stale, run `bun run eval:search -- --update`",
		);
	});

	test("is stale when there is no committed baseline", () => {
		const { verdict } = compareWithBaseline({
			...local(baseline),
			committed: null,
		});

		expect(verdict.freshness).toBe("stale");
	});
});

describe("gate", () => {
	test("passes when recall is equal in every scope", () => {
		const { verdict, text } = compareWithBaseline(local(baseline));

		expect(verdict.gate).toEqual({ status: GateStatus.Passed });
		expect(verdict.failed).toBe(false);
		expect(text).toContain("| pt | 100.0% → 100.0% (±0.0) |");
		expect(text).toContain("Gate: passed");
	});

	test("passes when recall goes up, and lists the better Entry", () => {
		const { verdict, text } = compareWithBaseline({
			...local(enImproved),
			committed: enImproved,
		});

		expect(verdict.gate).toEqual({ status: GateStatus.Passed });
		expect(verdict.failed).toBe(false);
		expect(text).toContain("| en | 75.0% → 100.0% (+25.0) |");
		expect(text).toContain("| overall | 83.3% → 100.0% (+16.7) |");
		expect(text).toContain(
			[
				"#### Better (1)",
				"",
				"- en · money trouble: 50.0% → 100.0%",
				"  - before: en-debt, pt-saude",
				"  - after: en-debt, en-job",
			].join("\n"),
		);
	});

	test("fails naming the scopes whose recall dropped, and lists the worse Entry", () => {
		const { verdict, text } = compareWithBaseline({
			...local(enDropped),
			committed: enDropped,
		});

		expect(verdict.gate).toEqual({
			status: GateStatus.Failed,
			dropped: ["en", "overall"],
		});
		expect(verdict.failed).toBe(true);
		expect(text).toContain("| en | 75.0% → 50.0% (−25.0) |");
		expect(text).toContain(
			[
				"#### Worse (1)",
				"",
				"- en · money trouble: 50.0% → 0.0%",
				"  - before: en-debt, pt-saude",
				"  - after: pt-saude",
			].join("\n"),
		);
		expect(text).toContain("Gate: failed, recall dropped in en, overall");
	});

	test("passes when an Entry gets worse but no scope drops", () => {
		const traded = withEntry(
			withEntry(
				baseline,
				"en: money trouble",
				{ recall: 1, ranked: ["en-debt", "en-job"] },
				baseline.recall,
			),
			"en: a new job",
			{ recall: 0, ranked: [] },
			baseline.recall,
		);

		const { verdict, text } = compareWithBaseline({
			...local(traded),
			committed: traded,
		});

		expect(verdict.gate).toEqual({ status: GateStatus.Passed });
		expect(text).toContain("#### Worse (1)");
		expect(text).toContain("  - after: nothing");
		expect(text).toContain("#### Better (1)");
	});

	test("reads overridden by label when the regression is accepted", () => {
		const { verdict, text } = compareWithBaseline({
			...local(enDropped),
			committed: enDropped,
			acceptRegression: true,
		});

		expect(verdict.gate).toEqual({
			status: GateStatus.Overridden,
			dropped: ["en", "overall"],
		});
		expect(verdict.failed).toBe(false);
		expect(text).toContain(
			"Gate: overridden by label, recall dropped in en, overall",
		);
	});

	test("skips the deltas when the eval set's fingerprint differs from the base", () => {
		const changedSet = { ...enDropped, fingerprint: "another" };

		const { verdict, text } = compareWithBaseline({
			...local(changedSet),
			committed: changedSet,
		});

		expect(verdict.gate).toEqual({ status: GateStatus.EvalSetChanged });
		expect(verdict.failed).toBe(false);
		expect(text).toContain("| en | 50.0% |");
		expect(text).not.toContain("→");
		expect(text).not.toContain("Worse");
		expect(text).toContain(
			"Gate: eval set changed, deltas skipped; run `bun run eval:search -- --update`",
		);
	});

	test("judges freshness only when there is no base baseline", () => {
		const { verdict, text } = compareWithBaseline({
			...local(enDropped),
			committed: enDropped,
			base: null,
		});

		expect(verdict.gate).toEqual({ status: GateStatus.NoBase });
		expect(verdict.freshness).toBe("fresh");
		expect(verdict.failed).toBe(false);
		expect(text).toContain("| en | 50.0% |");
		expect(text).toContain("Gate: no base baseline, freshness only");
	});
});

describe("mixed change", () => {
	test("fails with a message to split the PR", () => {
		const { verdict, text } = compareWithBaseline({
			...local(baseline),
			mixedChange: true,
		});

		expect(verdict.mixedChange).toBe(true);
		expect(verdict.failed).toBe(true);
		expect(text).toContain(
			"Mixed change: this PR changes the eval set and search code together. Split it into two PRs.",
		);
	});
});

describe("comparison text", () => {
	test("reads table, Worse, Better, unchanged count, then the status line", () => {
		const mixed = withEntry(
			withEntry(
				baseline,
				"en: a new job",
				{ recall: 0, ranked: ["en-debt"] },
				baseline.recall,
			),
			"en: money trouble",
			{ recall: 1, ranked: ["en-job", "en-debt"] },
			baseline.recall,
		);

		const { text } = compareWithBaseline({ ...local(mixed), committed: mixed });

		const order = [
			"| Scope | Recall@5 |",
			"#### Worse (1)",
			"#### Better (1)",
			"1 Entry with an unchanged ranking.",
			"Baseline: fresh · Gate: passed",
		].map((section) => text.indexOf(section));
		expect(order.every((position) => position >= 0)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(text.trimEnd().endsWith("Baseline: fresh · Gate: passed")).toBe(
			true,
		);
	});

	test("counts Entries reranked with the same recall apart from unchanged ones", () => {
		const reranked = withEntry(
			baseline,
			"en: money trouble",
			{ recall: 0.5, ranked: ["pt-saude", "en-debt"] },
			baseline.recall,
		);

		const { text } = compareWithBaseline({
			...local(reranked),
			committed: reranked,
		});

		expect(text).toContain(
			"2 Entries with an unchanged ranking, 1 reranked with the same recall.",
		);
		expect(text).not.toContain("Worse");
		expect(text).not.toContain("Better");
	});
});
