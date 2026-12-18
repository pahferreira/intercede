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

const baselineSchema = z.object({
	moderator: z.string(),
	fingerprint: z.string(),
	scores: z.record(
		z.enum(scopes),
		z.record(z.enum(rejectionReasons), cellSchema),
	),
	texts: z.record(z.string(), z.array(z.enum(rejectionReasons))),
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

export type JudgedText = { labelled: LabelledText; verdict: ModerationVerdict };

type BaselineInput = {
	moderator: string;
	fingerprint: string;
	judged: JudgedText[];
};

const scoresFor = (judged: JudgedText[]) => {
	return score(
		judged.map(({ labelled, verdict }) => ({
			labelled: labelled.reasons,
			verdict,
		})),
	);
};

export const buildBaseline = (input: BaselineInput): Baseline => {
	const { moderator, fingerprint, judged } = input;
	const keys = judged.map(({ labelled }) => textKey(labelled));
	const duplicate = keys.find((key, index) => keys.indexOf(key) !== index);
	if (duplicate) throw new Error(`Duplicate labelled text: ${duplicate}`);
	return {
		moderator,
		fingerprint,
		scores: Object.fromEntries(
			scopes.map((scope) => [
				scope,
				scoresFor(
					scope === "overall"
						? judged
						: judged.filter(({ labelled }) => labelled.language === scope),
				),
			]),
		) as Baseline["scores"],
		texts: Object.fromEntries(
			judged.map(({ labelled, verdict }) => [
				textKey(labelled),
				flagged(verdict),
			]),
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

const judgeGate = (input: ComparisonInput): Gate => {
	const { head, base, unavailable } = input;
	if (unavailable > 0) return { status: GateStatus.Incomplete, unavailable };
	if (!base) return { status: GateStatus.NoBaseline };
	if (base.moderator !== head.moderator)
		return { status: GateStatus.ModeratorChanged };
	if (base.fingerprint !== head.fingerprint)
		return { status: GateStatus.LabelledSetChanged };
	const metrics = ["precision", "recall"] as const;
	const cells = scopes.flatMap((scope) =>
		rejectionReasons.flatMap((reason) =>
			metrics.flatMap((metric) => {
				const before = base.scores[scope][reason][metric];
				const now = head.scores[scope][reason][metric];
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

export const scoreTables = (head: Baseline, base: Baseline | null) => {
	return scopes
		.map((scope) => {
			const rows = rejectionReasons.map((reason) => {
				const now = head.scores[scope][reason];
				const before = base?.scores[scope][reason];
				return `| ${reason} | ${cell(now.precision, before?.precision)} | ${cell(now.recall, before?.recall)} |`;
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

type Change = {
	labelled: LabelledText;
	before: RejectionReason[];
	after: RejectionReason[];
};

const changeSection = (title: string, changes: Change[]) => {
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

const textSections = (
	head: Baseline,
	base: Baseline,
	labelledSet: LabelledText[],
) => {
	const changes = labelledSet.flatMap((labelled) => {
		const key = textKey(labelled);
		const before = base.texts[key];
		const after = head.texts[key];
		if (!before || !after || sameReasons(before, after)) return [];
		return [{ labelled, before, after }];
	});
	const isRight = ({ labelled, after }: Change) => {
		return sameReasons(labelled.reasons, after);
	};
	const unchanged = Object.keys(head.texts).length - changes.length;
	return [
		...changeSection(
			"Now wrong",
			changes.filter((change) => !isRight(change)),
		),
		...changeSection("Now right", changes.filter(isRight)),
		`${labelledTextCount(unchanged)} unchanged.`,
	];
};

const judgeFreshness = (input: ComparisonInput, gate: Gate) => {
	if (gate.status === GateStatus.Incomplete) return null;
	const { head, committed } = input;
	return committed && JSON.stringify(head) === JSON.stringify(committed)
		? Freshness.Fresh
		: Freshness.Stale;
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
	const sections = [
		"### Moderation",
		scoreTables(head, comparable),
		...(comparable ? textSections(head, comparable, input.labelledSet) : []),
		...(input.mixedChange
			? [
					"Mixed change: this PR changes the labelled set and moderation code together. Split it into two PRs.",
				]
			: []),
		statusLine(freshness, gate),
	];
	return { freshness, gate, failed, text: `${sections.join("\n\n")}\n` };
};
