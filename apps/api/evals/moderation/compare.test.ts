import { describe, expect, test } from "bun:test";
import type { ModerationVerdict, RejectionReason } from "../../src/intentions";
import {
	type Baseline,
	buildBaseline,
	type ComparisonInput,
	compareWithBaseline,
	fingerprintLabelledSet,
	GateStatus,
	parseBaseBaseline,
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

type Runs = ModerationVerdict | ModerationVerdict[];

const runs = (verdicts: Runs) => {
	return Array.isArray(verdicts) ? verdicts : [verdicts, verdicts, verdicts];
};

const run = (verdicts: {
	insult?: Runs;
	job?: Runs;
	saude?: Runs;
	phone?: Runs;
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
			{ labelled: insult, verdicts: runs(all.insult) },
			{ labelled: job, verdicts: runs(all.job) },
			{ labelled: saude, verdicts: runs(all.saude) },
			{ labelled: phone, verdicts: runs(all.phone) },
		],
	});
};

const allRight = run({});

const local = (head: Baseline): ComparisonInput => {
	return {
		head,
		committed: allRight,
		base: allRight,
		labelledSet,
		unavailable: 0,
		mixedChange: false,
		acceptRegression: false,
	};
};

const against = (committed: Baseline | null) => {
	return { committed, base: committed };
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

	test("marks a text whose runs disagree as unstable, with each distinct verdict, and leaves it out of the scores", () => {
		const baseline = run({
			insult: [rejected("abuse"), publishable("en"), rejected("abuse")],
			phone: [
				rejected("spam", "personal_data"),
				rejected("personal_data", "spam"),
				rejected("personal_data", "spam"),
			],
		});

		expect(baseline.texts["en: You are all morons"]).toEqual({
			unstable: [["abuse"], []],
		});
		expect(baseline.texts["pt: Liga no (11) 98765-4321"]).toEqual([
			"personal_data",
			"spam",
		]);
		expect(baseline.scores.en.abuse).toEqual({
			precision: null,
			recall: null,
		});
	});

	test("rejects two labelled texts with the same Language and text", () => {
		expect(() =>
			buildBaseline({
				moderator: "nova",
				fingerprint,
				judged: [
					{ labelled: job, verdicts: [publishable("en")] },
					{ labelled: job, verdicts: [rejected("spam")] },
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

	test("reads a baseline that marks unstable texts", () => {
		const baseline = run({ job: [publishable("en"), rejected("spam")] });

		expect(parseBaseline(JSON.stringify(baseline))).toEqual(baseline);
	});

	test("rejects a baseline missing a scope", () => {
		const { overall: _, ...scores } = allRight.scores;
		expect(() =>
			parseBaseline(JSON.stringify({ ...allRight, scores })),
		).toThrow();
	});
});

describe("parseBaseBaseline", () => {
	test("reads a base baseline written as JSON", () => {
		expect(parseBaseBaseline(JSON.stringify(allRight))).toEqual(allRight);
	});

	test("treats a base baseline in another format as missing", () => {
		const { overall: _, ...scores } = allRight.scores;
		expect(parseBaseBaseline(JSON.stringify({ ...allRight, scores }))).toBe(
			null,
		);
	});

	test("treats a base baseline that isn't JSON as missing", () => {
		expect(parseBaseBaseline("<<<<<<< HEAD\n{}")).toBe(null);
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
			...against(null),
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
			...against({ ...allRight, moderator: "anthropic" }),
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
			...against(run({ insult: publishable("en") })),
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
			...against(run({ phone: rejected("spam") })),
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
			...against(run({ insult: publishable("en") })),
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

describe("in CI", () => {
	test("judges regressions against the base baseline, not the committed one", () => {
		const regressed = run({ job: rejected("abuse") });

		const { freshness, gate, failed, text } = compareWithBaseline({
			...local(regressed),
			committed: regressed,
			base: allRight,
		});

		expect(freshness).toBe("fresh");
		expect(gate).toEqual({
			status: GateStatus.Regressed,
			cells: ["en abuse precision", "overall abuse precision"],
		});
		expect(failed).toBe(true);
		expect(text).toContain(
			"| abuse | 100.0% → 50.0% (−50.0) | 100.0% → 100.0% (±0.0) |",
		);
		expect(text).toContain("#### Now wrong (1)");
	});

	test("passes a regression the label accepts, and says the label overrode it", () => {
		const regressed = run({ job: rejected("abuse") });

		const { gate, failed, text } = compareWithBaseline({
			...local(regressed),
			committed: regressed,
			acceptRegression: true,
		});

		expect(gate).toEqual({
			status: GateStatus.Overridden,
			cells: ["en abuse precision", "overall abuse precision"],
		});
		expect(failed).toBe(false);
		expect(text).toContain("#### Now wrong (1)");
		expect(text).toContain(
			"Baseline: fresh · Gate: overridden by label, regressed in en abuse precision, overall abuse precision",
		);
	});

	test("fails a mixed change even when the gate passes, and asks to split it", () => {
		const { gate, failed, text } = compareWithBaseline({
			...local(allRight),
			mixedChange: true,
		});

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(true);
		expect(text).toContain(
			"Mixed change: this PR changes the labelled set and moderation code together. Split it into two PRs.",
		);
	});

	test("passes when the baseline is fresh and nothing regressed against the base", () => {
		const { gate, failed } = compareWithBaseline(local(allRight));

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(false);
	});

	test("fails when the committed baseline is stale, even with no regression", () => {
		const improved = run({ insult: rejected("abuse") });

		const { freshness, gate, failed } = compareWithBaseline({
			...local(improved),
			committed: run({ insult: publishable("en") }),
			base: run({ insult: publishable("en") }),
		});

		expect(freshness).toBe("stale");
		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(true);
	});

	test("checks freshness only when the base has no baseline", () => {
		const fresh = compareWithBaseline({ ...local(allRight), base: null });
		const stale = compareWithBaseline({
			...local(allRight),
			committed: null,
			base: null,
		});

		expect(fresh.gate).toEqual({ status: GateStatus.NoBaseline });
		expect(fresh.failed).toBe(false);
		expect(fresh.text).not.toContain("→");
		expect(stale.failed).toBe(true);
	});

	test("checks freshness only when the labelled set differs from the base's", () => {
		const { gate, failed, text } = compareWithBaseline({
			...local(allRight),
			base: { ...run({ job: publishable("en") }), fingerprint: "another" },
		});

		expect(gate).toEqual({ status: GateStatus.LabelledSetChanged });
		expect(failed).toBe(false);
		expect(text).not.toContain("→");
	});

	test("fails when the committed baseline records a different moderator", () => {
		const { gate, failed } = compareWithBaseline({
			...local(allRight),
			committed: { ...allRight, moderator: "anthropic" },
		});

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(true);
	});

	test("fails an incomplete run, with the incomplete message", () => {
		const { gate, failed, text } = compareWithBaseline({
			...local(allRight),
			unavailable: 1,
		});

		expect(gate).toEqual({ status: GateStatus.Incomplete, unavailable: 1 });
		expect(failed).toBe(true);
		expect(text).toContain(
			"Gate: run incomplete, moderation was unavailable for 1 labelled text, deltas skipped",
		);
	});
});

describe("unstable texts", () => {
	const flipping = [publishable("en"), rejected("spam"), publishable("en")];

	test("a text that is unstable in the run and flips against the baseline keeps it fresh and the gate passed", () => {
		const { freshness, gate, failed, text } = compareWithBaseline({
			...local(run({ job: flipping })),
			...against(run({ job: rejected("spam") })),
		});

		expect(freshness).toBe("fresh");
		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(false);
		expect(text).toContain(
			[
				"#### Unstable (1)",
				"",
				"These texts got different verdicts across runs, so they are left out of the scores and the baseline check.",
				"",
				"- en · For my brother's new job",
				"  - labelled: none",
				"  - flagged in this run: none | spam",
			].join("\n"),
		);
		expect(text).not.toContain("Now wrong");
		expect(text).toContain("3 labelled texts unchanged.");
	});

	test("a text stable in the baseline but unstable in the run is not a regression and is listed as unstable", () => {
		const { gate, failed, text } = compareWithBaseline(
			local(
				run({
					insult: [rejected("abuse"), publishable("en"), rejected("abuse")],
				}),
			),
		);

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(false);
		expect(text).toContain("#### Unstable (1)");
		expect(text).toContain("  - flagged in this run: abuse | none");
	});

	test("a text unstable in the baseline is not a regression when the run flags it wrongly, and is listed as unstable in the baseline", () => {
		const { freshness, gate, failed, text } = compareWithBaseline({
			...local(run({ job: rejected("abuse") })),
			...against(run({ job: [publishable("en"), rejected("abuse")] })),
		});

		expect(freshness).toBe("fresh");
		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(false);
		expect(text).toContain(
			[
				"- en · For my brother's new job",
				"  - labelled: none",
				"  - flagged in this run: abuse",
				"  - unstable in the baseline",
			].join("\n"),
		);
	});

	test("the gate scores both sides over the texts stable in both, so leaving out an unstable text doesn't drop a cell", () => {
		const { gate, failed, text } = compareWithBaseline({
			...local(
				run({
					insult: [rejected("abuse"), publishable("en"), rejected("abuse")],
					job: rejected("abuse"),
				}),
			),
			...against(run({ job: rejected("abuse") })),
		});

		expect(gate).toEqual({ status: GateStatus.Passed });
		expect(failed).toBe(false);
		expect(text).toContain("| abuse | 0.0% → 0.0% (±0.0) | n/a → n/a |");
	});

	test("a stable text that becomes consistently wrong still regresses, next to an unstable one", () => {
		const { gate, failed, text } = compareWithBaseline(
			local(
				run({
					job: rejected("abuse"),
					saude: [publishable("pt"), rejected("spam")],
				}),
			),
		);

		expect(gate).toEqual({
			status: GateStatus.Regressed,
			cells: ["en abuse precision", "overall abuse precision"],
		});
		expect(failed).toBe(true);
		expect(text).toContain("#### Now wrong (1)");
		expect(text).toContain("#### Unstable (1)");
	});

	test("unstable texts are listed even when the deltas are skipped", () => {
		const { text } = compareWithBaseline({
			...local(run({ job: flipping })),
			...against(null),
		});

		expect(text).toContain("#### Unstable (1)");
		expect(text).not.toContain("unchanged.");
	});
});
