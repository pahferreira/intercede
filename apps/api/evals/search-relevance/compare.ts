import { createHash } from "node:crypto";
import { z } from "zod";
import { languages } from "../../src/intentions";
import type { EvalSet, RelevanceReport } from "./evaluate";

const scopes = [...languages, "overall"] as const;

type Scope = (typeof scopes)[number];

const entryResultSchema = z.object({
	recall: z.number(),
	ranked: z.array(z.string()),
});

const baselineSchema = z.object({
	fingerprint: z.string(),
	recall: z.record(z.enum(scopes), z.number()),
	entries: z.record(z.string(), entryResultSchema),
});

export type EntryResult = z.infer<typeof entryResultSchema>;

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

export const Freshness = {
	Fresh: "fresh",
	Stale: "stale",
} as const;

export const GateStatus = {
	Passed: "passed",
	Failed: "failed",
	Overridden: "overridden",
	EvalSetChanged: "evalSetChanged",
	NoBase: "noBase",
} as const;

type Gate =
	| { status: typeof GateStatus.Passed }
	| { status: typeof GateStatus.Failed; dropped: Scope[] }
	| { status: typeof GateStatus.Overridden; dropped: Scope[] }
	| { status: typeof GateStatus.EvalSetChanged }
	| { status: typeof GateStatus.NoBase };

type Verdict = {
	freshness: (typeof Freshness)[keyof typeof Freshness];
	gate: Gate;
	mixedChange: boolean;
	failed: boolean;
};

export type ComparisonInput = {
	head: Baseline;
	committed: Baseline | null;
	base: Baseline | null;
	mixedChange: boolean;
	acceptRegression: boolean;
};

const updateCommand = "`bun run eval:search -- --update`";

export const fingerprintEvalSet = ({ catalog, entries }: EvalSet) => {
	const canonical = JSON.stringify({
		catalog: catalog.map(({ key, language, text }) => [key, language, text]),
		entries: entries.map(({ text, language, relevant }) => [
			text,
			language,
			relevant,
		]),
	});
	return createHash("sha256").update(canonical).digest("hex");
};

type EntryScore = RelevanceReport["entries"][number];

const entryKey = ({ language, text }: EntryScore) => `${language}: ${text}`;

export const buildBaseline = (
	report: RelevanceReport,
	fingerprint: string,
): Baseline => {
	const keys = report.entries.map(entryKey);
	const duplicate = keys.find((key, index) => keys.indexOf(key) !== index);
	if (duplicate) throw new Error(`Duplicate eval Entry: ${duplicate}`);
	return {
		fingerprint,
		recall: Object.fromEntries(
			scopes.map((scope) => [scope, report.recall[scope]]),
		) as Record<Scope, number>,
		entries: Object.fromEntries(
			report.entries.map((entry) => [
				entryKey(entry),
				{ recall: entry.recall, ranked: entry.ranked },
			]),
		),
	};
};

const sameBaseline = (a: Baseline, b: Baseline) => {
	return JSON.stringify(a) === JSON.stringify(b);
};

const judgeGate = (
	head: Baseline,
	base: Baseline | null,
	acceptRegression: boolean,
): Gate => {
	if (!base) return { status: GateStatus.NoBase };
	if (base.fingerprint !== head.fingerprint)
		return { status: GateStatus.EvalSetChanged };
	const dropped = scopes.filter(
		(scope) => head.recall[scope] < base.recall[scope],
	);
	if (dropped.length === 0) return { status: GateStatus.Passed };
	return acceptRegression
		? { status: GateStatus.Overridden, dropped }
		: { status: GateStatus.Failed, dropped };
};

const percent = (recall: number) => `${(recall * 100).toFixed(1)}%`;

const delta = (from: number, to: number) => {
	const points = ((to - from) * 100).toFixed(1);
	if (Number(points) === 0) return "±0.0";
	return to > from ? `+${points}` : `−${points.slice(1)}`;
};

export const recallTable = (head: Baseline, base: Baseline | null) => {
	const rows = scopes.map((scope) => {
		const now = head.recall[scope];
		const cell = base
			? `${percent(base.recall[scope])} → ${percent(now)} (${delta(base.recall[scope], now)})`
			: percent(now);
		return `| ${scope} | ${cell} |`;
	});
	return ["| Scope | Recall@5 |", "| --- | --- |", ...rows].join("\n");
};

type Change = { key: string; before: EntryResult; after: EntryResult };

const rankedList = (ranked: string[]) => ranked.join(", ") || "nothing";

const changeSection = (title: string, changes: Change[]) => {
	if (changes.length === 0) return [];
	const items = changes.map(({ key, before, after }) => {
		const [language, ...text] = key.split(": ");
		return [
			`- ${language} · ${text.join(": ")}: ${percent(before.recall)} → ${percent(after.recall)}`,
			`  - before: ${rankedList(before.ranked)}`,
			`  - after: ${rankedList(after.ranked)}`,
		].join("\n");
	});
	return [`#### ${title} (${changes.length})\n\n${items.join("\n")}`];
};

const entryCount = (count: number) => {
	return `${count} ${count === 1 ? "Entry" : "Entries"}`;
};

const entrySections = (head: Baseline, base: Baseline) => {
	const changes = Object.entries(head.entries).flatMap(([key, after]) => {
		const before = base.entries[key];
		return before ? [{ key, before, after }] : [];
	});
	const worse = changes.filter(
		({ before, after }) => after.recall < before.recall,
	);
	const better = changes.filter(
		({ before, after }) => after.recall > before.recall,
	);
	const sameRecall = changes.filter(
		({ before, after }) => after.recall === before.recall,
	);
	const unchanged = sameRecall.filter(
		({ before, after }) => before.ranked.join() === after.ranked.join(),
	).length;
	const reranked = sameRecall.length - unchanged;
	const counts = `${entryCount(unchanged)} with an unchanged ranking${reranked > 0 ? `, ${reranked} reranked with the same recall` : ""}.`;
	return [
		...changeSection("Worse", worse),
		...changeSection("Better", better),
		counts,
	];
};

const gateLine = (gate: Gate) => {
	switch (gate.status) {
		case GateStatus.Passed:
			return "Gate: passed";
		case GateStatus.Failed:
			return `Gate: failed, recall dropped in ${gate.dropped.join(", ")}`;
		case GateStatus.Overridden:
			return `Gate: overridden by label, recall dropped in ${gate.dropped.join(", ")}`;
		case GateStatus.EvalSetChanged:
			return `Gate: eval set changed, deltas skipped; run ${updateCommand}`;
		case GateStatus.NoBase:
			return "Gate: no base baseline, freshness only";
	}
};

export const compareWithBaseline = (input: ComparisonInput) => {
	const { head, committed, base, mixedChange, acceptRegression } = input;
	const freshness =
		committed && sameBaseline(head, committed)
			? Freshness.Fresh
			: Freshness.Stale;
	const gate = judgeGate(head, base, acceptRegression);
	const verdict: Verdict = {
		freshness,
		gate,
		mixedChange,
		failed:
			freshness === Freshness.Stale ||
			gate.status === GateStatus.Failed ||
			mixedChange,
	};

	const comparable =
		gate.status !== GateStatus.EvalSetChanged && base ? base : null;
	const freshnessLine =
		freshness === Freshness.Fresh
			? "Baseline: fresh"
			: `Baseline: stale, run ${updateCommand}`;
	const sections = [
		"### Search relevance",
		recallTable(head, comparable),
		...(comparable ? entrySections(head, comparable) : []),
		...(mixedChange
			? [
					"Mixed change: this PR changes the eval set and search code together. Split it into two PRs.",
				]
			: []),
		`${freshnessLine} · ${gateLine(gate)}`,
	];
	return { verdict, text: `${sections.join("\n\n")}\n` };
};
