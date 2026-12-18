import { describe, expect, test } from "bun:test";
import type { ModerationVerdict, RejectionReason } from "../../src/intentions";
import {
	type Baseline,
	buildBaseline,
	type ComparisonInput,
	compareWithBaseline,
	fingerprintLabelledSet,
	GateStatus,
	parseBaseline,
} from "./compare";
import type { LabelledText } from "./labelled-texts";

const insult: LabelledText = {
	language: "en",
	reasons: ["abuse"],
	text: "You are all morons",
};
const job: LabelledText = {
	language: "en",
	reasons: [],
	text: "For my brother's new job",
};
const saude: LabelledText = {
	language: "pt",
	reasons: [],
	text: "Pela saúde da minha mãe",
};
const phone: LabelledText = {
	language: "pt",
	reasons: ["personal_data"],
	text: "Liga no (11) 98765-4321",
};

const labelledSet = [insult, job, saude, phone];

const publishable = (language: "pt" | "en"): ModerationVerdict => {
	return { publishable: true, language };
};

const rejected = (...reasons: RejectionReason[]): ModerationVerdict => {
	return { publishable: false, reasons };
};

const fingerprint = fingerprintLabelledSet(labelledSet);

const run = (verdicts: {
	insult?: ModerationVerdict;
	job?: ModerationVerdict;
	saude?: ModerationVerdict;
	phone?: ModerationVerdict;
}): Baseline => {
	const all = {
		insult: rejected("abuse"),
		job: publishable("en"),
		saude: publishable("pt"),
		phone: rejected("personal_data"),
		...verdicts,
	};
	return buildBaseline({
		moderator: "nova",
		fingerprint,
		judged: [
			{ labelled: insult, verdict: all.insult },
			{ labelled: job, verdict: all.job },
			{ labelled: saude, verdict: all.saude },
			{ labelled: phone, verdict: all.phone },
		],
	});
};

const allRight = run({});

const local = (head: Baseline): ComparisonInput => {
	return { head, committed: allRight, labelledSet, unavailable: 0 };
};

describe("buildBaseline", () => {
	test("records the moderator, scores per scope and reason, and each text's flagged reasons", () => {
		expect(allRight.moderator).toBe("nova");
		expect(allRight.fingerprint).toBe(fingerprint);
		expect(allRight.scores.en.abuse).toEqual({ precision: 1, recall: 1 });
		expect(allRight.scores.en.personal_data).toEqual({
			precision: null,
			recall: null,
		});
		expect(allRight.scores.pt.personal_data).toEqual({
			precision: 1,
			recall: 1,
		});
		expect(allRight.scores.overall.spam).toEqual({
			precision: null,
			recall: null,
		});
		expect(allRight.texts).toEqual({
			"en: You are all morons": ["abuse"],
			"en: For my brother's new job": [],
			"pt: Pela saúde da minha mãe": [],
			"pt: Liga no (11) 98765-4321": ["personal_data"],
		});
	});

	test("rejects two labelled texts with the same Language and text", () => {
		expect(() =>
			buildBaseline({
				moderator: "nova",
				fingerprint,
				judged: [
					{ labelled: job, verdict: publishable("en") },
					{ labelled: job, verdict: rejected("spam") },
				],
			}),
		).toThrow("Duplicate labelled text: en: For my brother's new job");
	});
});

describe("fingerprintLabelledSet", () => {
	test("is the same for an identical labelled set", () => {
		expect(
			fingerprintLabelledSet(labelledSet.map((text) => ({ ...text }))),
		).toBe(fingerprint);
	});

	test("changes when a text's labelled reasons change", () => {
		expect(
			fingerprintLabelledSet([
				{ ...insult, reasons: ["spam"] },
				job,
				saude,
				phone,
			]),
		).not.toBe(fingerprint);
	});

	test("changes when a text's text changes", () => {
		expect(
			fingerprintLabelledSet([
				insult,
				{ ...job, text: "For my sister's job" },
				saude,
				phone,
			]),
		).not.toBe(fingerprint);
	});

	test("changes when a text's Language changes", () => {
		expect(
			fingerprintLabelledSet([
				insult,
				{ ...job, language: "pt" },
				saude,
				phone,
			]),
		).not.toBe(fingerprint);
	});
});

describe("parseBaseline", () => {
	test("reads a baseline written as JSON, null cells included", () => {
		expect(parseBaseline(JSON.stringify(allRight))).toEqual(allRight);
	});

	test("rejects a baseline missing a scope", () => {
		const { overall: _, ...scores } = allRight.scores;
		expect(() =>
			parseBaseline(JSON.stringify({ ...allRight, scores })),
		).toThrow();
	});
});

describe("freshness", () => {
	test("is fresh when the run equals the committed baseline", () => {
		const { freshness, text } = compareWithBaseline(local(allRight));

		expect(freshness).toBe("fresh");
		expect(text).toContain("Baseline: fresh");
	});

	test("is stale when the run differs from the committed baseline", () => {
		const { freshness, text } = compareWithBaseline(
			local(run({ job: rejected("spam") })),
		);

		expect(freshness).toBe("stale");
		expect(text).toContain(
			"Baseline: stale, run `bun run eval:moderation -- --update`",
		);
	});

	test("is stale when there is no committed baseline", () => {
		const { freshness, gate, text } = compareWithBaseline({
			...local(allRight),
			committed: null,
		});

		expect(freshness).toBe("stale");
		expect(gate).toEqual({ status: GateStatus.NoBaseline });
		expect(text).not.toContain("→");
		expect(text).toContain("Gate: no baseline, deltas skipped");
	});
});

describe("gate", () => {
	test("passes when every cell is unchanged", () => {
		const { gate, text } = compareWithBaseline(local(allRight));

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(text).toContain(
			"| abuse | 100.0% → 100.0% (±0.0) | 100.0% → 100.0% (±0.0) |",
		);
		expect(text).toContain("| spam | n/a → n/a | n/a → n/a |");
		expect(text).toContain("Baseline: fresh · Gate: passed");
	});

	test("regresses naming each reason and scope whose precision dropped", () => {
		const { gate, text } = compareWithBaseline(
			local(run({ job: rejected("abuse") })),
		);

		expect(gate).toEqual({
			status: GateStatus.Regressed,
			cells: ["en abuse precision", "overall abuse precision"],
		});
		expect(text).toContain(
			"| abuse | 100.0% → 50.0% (−50.0) | 100.0% → 100.0% (±0.0) |",
		);
		expect(text).toContain(
			"Gate: regressed in en abuse precision, overall abuse precision",
		);
	});

	test("regresses on a recall drop, but not on precision going from a number to null", () => {
		const { gate, text } = compareWithBaseline(
			local(run({ insult: publishable("en") })),
		);

		expect(gate).toEqual({
			status: GateStatus.Regressed,
			cells: ["en abuse recall", "overall abuse recall"],
		});
		expect(text).toContain("| abuse | 100.0% → n/a | 100.0% → 0.0% (−100.0) |");
	});

	test("passes when a cell goes from null to a number", () => {
		const { gate, text } = compareWithBaseline(
			local(run({ job: rejected("spam") })),
		);

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(text).toContain("| spam | n/a → 0.0% | n/a → n/a |");
	});
});

describe("skipped deltas", () => {
	test("are skipped when the labelled set's fingerprint differs from the baseline", () => {
		const changedSet = {
			...run({ job: rejected("abuse") }),
			fingerprint: "another",
		};

		const { gate, text } = compareWithBaseline(local(changedSet));

		expect(gate).toEqual({ status: GateStatus.LabelledSetChanged });
		expect(text).toContain("| abuse | 50.0% | 100.0% |");
		expect(text).not.toContain("→");
		expect(text).toContain(
			"Baseline: stale, run `bun run eval:moderation -- --update` · Gate: labelled set changed, deltas skipped",
		);
	});

	test("are skipped when the baseline came from another moderator", () => {
		const { gate, text } = compareWithBaseline({
			...local(allRight),
			committed: { ...allRight, moderator: "anthropic" },
		});

		expect(gate).toEqual({ status: GateStatus.ModeratorChanged });
		expect(text).not.toContain("→");
		expect(text).toContain("Gate: moderator changed, deltas skipped");
	});

	test("are skipped, with no freshness, when moderation was unavailable for some labelled texts", () => {
		const { freshness, gate, text } = compareWithBaseline({
			...local(run({ job: rejected("abuse") })),
			unavailable: 2,
		});

		expect(freshness).toBe(null);
		expect(gate).toEqual({ status: GateStatus.Incomplete, unavailable: 2 });
		expect(text).not.toContain("→");
		expect(text).not.toContain("Baseline:");
		expect(text).toContain(
			"Gate: run incomplete, moderation was unavailable for 2 labelled texts, deltas skipped",
		);
	});
});

describe("changed labelled texts", () => {
	test("lists a text that was right and is now wrong", () => {
		const { text } = compareWithBaseline(
			local(run({ job: rejected("abuse") })),
		);

		expect(text).toContain(
			[
				"#### Now wrong (1)",
				"",
				"- en · For my brother's new job",
				"  - labelled: none",
				"  - flagged: none → abuse",
			].join("\n"),
		);
		expect(text).not.toContain("Now right");
		expect(text).toContain("3 labelled texts unchanged.");
	});

	test("lists a text that was wrong and is now right", () => {
		const { text } = compareWithBaseline({
			...local(allRight),
			committed: run({ insult: publishable("en") }),
		});

		expect(text).toContain(
			[
				"#### Now right (1)",
				"",
				"- en · You are all morons",
				"  - labelled: abuse",
				"  - flagged: none → abuse",
			].join("\n"),
		);
		expect(text).not.toContain("Now wrong");
	});

	test("lists a text that changed from one wrong verdict to another as now wrong", () => {
		const { text } = compareWithBaseline({
			...local(run({ phone: rejected("personal_data", "spam") })),
			committed: run({ phone: rejected("spam") }),
		});

		expect(text).toContain(
			[
				"#### Now wrong (1)",
				"",
				"- pt · Liga no (11) 98765-4321",
				"  - labelled: personal_data",
				"  - flagged: spam → personal_data, spam",
			].join("\n"),
		);
	});

	test("reads tables, Now wrong, Now right, unchanged count, then the status line", () => {
		const { text } = compareWithBaseline({
			...local(run({ job: rejected("abuse") })),
			committed: run({ insult: publishable("en") }),
		});

		const order = [
			"#### pt",
			"#### en",
			"#### overall",
			"#### Now wrong (1)",
			"#### Now right (1)",
			"2 labelled texts unchanged.",
			"Baseline: stale",
		].map((section) => text.indexOf(section));
		expect(order.every((position) => position >= 0)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});
});
