import { createHash } from "node:crypto";
import { z } from "zod";
import {
	languages,
	type ModerationVerdict,
	type RejectionReason,
	rejectionReasons,
} from "../../src/intentions";
import type { LabelledText } from "./labelled-texts";
import { flagged, sameReasons, score } from "./score";

const scopes = [...languages, "overall"] as const;

const cellSchema = z.object({
	precision: z.number().nullable(),
	recall: z.number().nullable(),
});

const reasonsSchema = z.array(z.enum(rejectionReasons));

const unstableSchema = z.object({ unstable: z.array(reasonsSchema) });

const baselineSchema = z.object({
	moderator: z.string(),
	fingerprint: z.string(),
	scores: z.record(
		z.enum(scopes),
		z.record(z.enum(rejectionReasons), cellSchema),
	),
	texts: z.record(z.string(), z.union([reasonsSchema, unstableSchema])),
});

export type Baseline = z.infer<typeof baselineSchema>;

export const parseBaseline = (json: string): Baseline => {
	return baselineSchema.parse(JSON.parse(json));
};

export const parseBaseBaseline = (json: string): Baseline | null => {
	try {
		return parseBaseline(json);
	} catch {
		return null;
	}
};

export const fingerprintLabelledSet = (labelledSet: LabelledText[]) => {
	const canonical = JSON.stringify(
		labelledSet.map(({ text, language, reasons }) => [text, language, reasons]),
	);
	return createHash("sha256").update(canonical).digest("hex");
};

const textKey = ({ language, text }: LabelledText) => {
	return `${language}: ${text}`;
};

export type JudgedText = {
	labelled: LabelledText;
	verdicts: ModerationVerdict[];
};

type TextResult = Baseline["texts"][string];

const stableReasons = (result: TextResult | undefined) => {
	return Array.isArray(result) ? result : null;
};

const resultOf = (verdicts: ModerationVerdict[]): TextResult => {
	const distinct = verdicts
		.map(flagged)
		.map((reasons) => [...reasons].sort())
		.filter(
			(reasons, index, all) =>
				all.findIndex((other) => sameReasons(other, reasons)) === index,
		);
	const [only] = distinct;
	if (!only) throw new Error("a judged text has no verdict");
	return distinct.length === 1 ? only : { unstable: distinct };
};

type BaselineInput = {
	moderator: string;
	fingerprint: string;
	judged: JudgedText[];
};

type StableText = { labelled: LabelledText; reasons: RejectionReason[] };

const verdictFor = ({ labelled, reasons }: StableText): ModerationVerdict => {
	return reasons.length === 0
		? { publishable: true, language: labelled.language }
		: { publishable: false, reasons };
};

const scoresFor = (texts: StableText[]) => {
	return Object.fromEntries(
		scopes.map((scope) => [
			scope,
			score(
				texts
					.filter(
						({ labelled }) =>
							scope === "overall" || labelled.language === scope,
					)
					.map((text) => ({
						labelled: text.labelled.reasons,
						verdict: verdictFor(text),
					})),
			),
		]),
	) as Baseline["scores"];
};

export const buildBaseline = (input: BaselineInput): Baseline => {
	const { moderator, fingerprint, judged } = input;
	const keys = judged.map(({ labelled }) => textKey(labelled));
	const duplicate = keys.find((key, index) => keys.indexOf(key) !== index);
	if (duplicate) throw new Error(`Duplicate labelled text: ${duplicate}`);
	const texts = judged.map(({ labelled, verdicts }) => ({
		labelled,
		result: resultOf(verdicts),
	}));
	return {
		moderator,
		fingerprint,
		scores: scoresFor(
			texts.flatMap(({ labelled, result }) => {
				const reasons = stableReasons(result);
				return reasons ? [{ labelled, reasons }] : [];
			}),
		),
		texts: Object.fromEntries(
			texts.map(({ labelled, result }) => [textKey(labelled), result]),
		),
	};
};

const Freshness = {
	Fresh: "fresh",
	Stale: "stale",
} as const;

type Freshness = (typeof Freshness)[keyof typeof Freshness];

export const GateStatus = {
	Passed: "passed",
	Regressed: "regressed",
	Overridden: "overridden",
	LabelledSetChanged: "labelledSetChanged",
	ModeratorChanged: "moderatorChanged",
	NoBaseline: "noBaseline",
	Incomplete: "incomplete",
} as const;

type Gate =
	| { status: typeof GateStatus.Passed }
	| { status: typeof GateStatus.Regressed; cells: string[] }
	| { status: typeof GateStatus.Overridden; cells: string[] }
	| { status: typeof GateStatus.LabelledSetChanged }
	| { status: typeof GateStatus.ModeratorChanged }
	| { status: typeof GateStatus.NoBaseline }
	| { status: typeof GateStatus.Incomplete; unavailable: number };

export type ComparisonInput = {
	head: Baseline;
	committed: Baseline | null;
	base: Baseline | null;
	labelledSet: LabelledText[];
	unavailable: number;
	mixedChange: boolean;
	acceptRegression: boolean;
};

const updateCommand = "`bun run eval:moderation -- --update`";

type ComparedText = {
	labelled: LabelledText;
	before: RejectionReason[];
	after: RejectionReason[];
};

const stableInBoth = (
	head: Baseline,
	other: Baseline,
	labelledSet: LabelledText[],
): ComparedText[] => {
	return labelledSet.flatMap((labelled) => {
		const key = textKey(labelled);
		const before = stableReasons(other.texts[key]);
		const after = stableReasons(head.texts[key]);
		return before && after ? [{ labelled, before, after }] : [];
	});
};

const comparedScores = (compared: ComparedText[]) => {
	return {
		before: scoresFor(
			compared.map(({ labelled, before }) => ({ labelled, reasons: before })),
		),
		after: scoresFor(
			compared.map(({ labelled, after }) => ({ labelled, reasons: after })),
		),
	};
};

const judgeGate = (input: ComparisonInput): Gate => {
	const { head, base, unavailable } = input;
	if (unavailable > 0) return { status: GateStatus.Incomplete, unavailable };
	if (!base) return { status: GateStatus.NoBaseline };
	if (base.moderator !== head.moderator)
		return { status: GateStatus.ModeratorChanged };
	if (base.fingerprint !== head.fingerprint)
		return { status: GateStatus.LabelledSetChanged };
	const scores = comparedScores(stableInBoth(head, base, input.labelledSet));
	const metrics = ["precision", "recall"] as const;
	const cells = scopes.flatMap((scope) =>
		rejectionReasons.flatMap((reason) =>
			metrics.flatMap((metric) => {
				const before = scores.before[scope][reason][metric];
				const now = scores.after[scope][reason][metric];
				const dropped = before !== null && now !== null && now < before;
				return dropped ? [`${scope} ${reason} ${metric}`] : [];
			}),
		),
	);
	if (cells.length === 0) return { status: GateStatus.Passed };
	return input.acceptRegression
		? { status: GateStatus.Overridden, cells }
		: { status: GateStatus.Regressed, cells };
};

const percent = (value: number | null) => {
	return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
};

const delta = (from: number, to: number) => {
	const points = ((to - from) * 100).toFixed(1);
	if (Number(points) === 0) return "±0.0";
	return to > from ? `+${points}` : `−${points.slice(1)}`;
};

const cell = (now: number | null, before: number | null | undefined) => {
	if (before === undefined) return percent(now);
	const change =
		before !== null && now !== null ? ` (${delta(before, now)})` : "";
	return `${percent(before)} → ${percent(now)}${change}`;
};

type Scores = Baseline["scores"];

export const scoreTables = (after: Scores, before: Scores | null) => {
	return scopes
		.map((scope) => {
			const rows = rejectionReasons.map((reason) => {
				const now = after[scope][reason];
				const then = before?.[scope][reason];
				return `| ${reason} | ${cell(now.precision, then?.precision)} | ${cell(now.recall, then?.recall)} |`;
			});
			return [
				`#### ${scope}`,
				"",
				"| Reason | Precision | Recall |",
				"| --- | --- | --- |",
				...rows,
			].join("\n");
		})
		.join("\n\n");
};

const labelledTextCount = (count: number) => {
	return `${count} labelled ${count === 1 ? "text" : "texts"}`;
};

const gateLine = (gate: Gate) => {
	switch (gate.status) {
		case GateStatus.Passed:
			return "Gate: passed";
		case GateStatus.Regressed:
			return `Gate: regressed in ${gate.cells.join(", ")}`;
		case GateStatus.Overridden:
			return `Gate: overridden by label, regressed in ${gate.cells.join(", ")}`;
		case GateStatus.LabelledSetChanged:
			return "Gate: labelled set changed, deltas skipped";
		case GateStatus.ModeratorChanged:
			return "Gate: moderator changed, deltas skipped";
		case GateStatus.NoBaseline:
			return "Gate: no baseline, deltas skipped";
		case GateStatus.Incomplete:
			return `Gate: run incomplete, moderation was unavailable for ${labelledTextCount(gate.unavailable)}, deltas skipped`;
	}
};

const reasonList = (reasons: RejectionReason[]) => {
	return reasons.join(", ") || "none";
};

const changeSection = (title: string, changes: ComparedText[]) => {
	if (changes.length === 0) return [];
	const items = changes.map(({ labelled, before, after }) => {
		return [
			`- ${labelled.language} · ${labelled.text}`,
			`  - labelled: ${reasonList(labelled.reasons)}`,
			`  - flagged: ${reasonList(before)} → ${reasonList(after)}`,
		].join("\n");
	});
	return [`#### ${title} (${changes.length})\n\n${items.join("\n")}`];
};

const textSections = (compared: ComparedText[]) => {
	const changes = compared.filter(
		({ before, after }) => !sameReasons(before, after),
	);
	const isRight = ({ labelled, after }: ComparedText) => {
		return sameReasons(labelled.reasons, after);
	};
	return [
		...changeSection(
			"Now wrong",
			changes.filter((change) => !isRight(change)),
		),
		...changeSection("Now right", changes.filter(isRight)),
	];
};

const unstableSection = (
	head: Baseline,
	base: Baseline | null,
	labelledSet: LabelledText[],
) => {
	const items = labelledSet.flatMap((labelled) => {
		const key = textKey(labelled);
		const now = head.texts[key];
		const before = base?.texts[key];
		const unstableBefore = before !== undefined && !stableReasons(before);
		if (!now || (Array.isArray(now) && !unstableBefore)) return [];
		const flaggedNow = Array.isArray(now) ? [now] : now.unstable;
		return [
			[
				`- ${labelled.language} · ${labelled.text}`,
				`  - labelled: ${reasonList(labelled.reasons)}`,
				`  - flagged in this run: ${flaggedNow.map(reasonList).join(" | ")}`,
				...(unstableBefore ? ["  - unstable in the baseline"] : []),
			].join("\n"),
		];
	});
	if (items.length === 0) return [];
	return [
		`#### Unstable (${items.length})\n\nThese texts got different verdicts across runs, so they are left out of the scores and the baseline check.\n\n${items.join("\n")}`,
	];
};

const judgeFreshness = (input: ComparisonInput, gate: Gate) => {
	if (gate.status === GateStatus.Incomplete) return null;
	const { head, committed, labelledSet } = input;
	if (
		!committed ||
		committed.moderator !== head.moderator ||
		committed.fingerprint !== head.fingerprint
	) {
		return Freshness.Stale;
	}
	const drifted = stableInBoth(head, committed, labelledSet).some(
		({ before, after }) => !sameReasons(before, after),
	);
	return drifted ? Freshness.Stale : Freshness.Fresh;
};

const statusLine = (freshness: Freshness | null, gate: Gate) => {
	if (freshness === null) return gateLine(gate);
	const freshnessLine =
		freshness === Freshness.Fresh
			? "Baseline: fresh"
			: `Baseline: stale, run ${updateCommand}`;
	return `${freshnessLine} · ${gateLine(gate)}`;
};

export const compareWithBaseline = (input: ComparisonInput) => {
	const { head, base } = input;
	const gate = judgeGate(input);
	const freshness = judgeFreshness(input, gate);
	const failed =
		freshness === Freshness.Stale ||
		gate.status === GateStatus.Regressed ||
		gate.status === GateStatus.Incomplete ||
		input.mixedChange;
	const comparable =
		gate.status === GateStatus.Passed ||
		gate.status === GateStatus.Regressed ||
		gate.status === GateStatus.Overridden
			? base
			: null;
	const compared = comparable
		? stableInBoth(head, comparable, input.labelledSet)
		: null;
	const scores = compared ? comparedScores(compared) : null;
	const unchanged = compared?.filter(({ before, after }) =>
		sameReasons(before, after),
	).length;
	const sections = [
		"### Moderation",
		scoreTables(scores?.after ?? head.scores, scores?.before ?? null),
		...(compared ? textSections(compared) : []),
		...unstableSection(head, comparable, input.labelledSet),
		...(unchanged === undefined
			? []
			: [`${labelledTextCount(unchanged)} unchanged.`]),
		...(input.mixedChange
			? [
					"Mixed change: this PR changes the labelled set and moderation code together. Split it into two PRs.",
				]
			: []),
		statusLine(freshness, gate),
	];
	return { freshness, gate, failed, text: `${sections.join("\n\n")}\n` };
};
