import { type Language, languages } from "../../src/intentions";
import {
	createFindIntentions,
	createKeepCatalogInStep,
	type Embed,
	type Translate,
} from "../../src/intercession";
import type { Analytics } from "../../src/platform/analytics-port";
import type { Database } from "../../src/platform/database";
import { recallAt } from "./recall";

const k = 5;

export type CatalogIntention = {
	key: string;
	language: Language;
	text: string;
};

export type EvalEntry = {
	text: string;
	language: Language;
	relevant: string[];
};

export type EvalSet = { catalog: CatalogIntention[]; entries: EvalEntry[] };

type EntryScore = {
	text: string;
	language: Language;
	recall: number;
	ranked: string[];
};

export type RelevanceReport = {
	entries: EntryScore[];
	recall: Record<Language | "overall", number>;
};

type EvaluateDeps = { database: Database; embed: Embed; translate: Translate };

const collectExceptions = () => {
	const exceptions: unknown[] = [];
	const analytics: Analytics = {
		captureException: (error) => {
			exceptions.push(error);
		},
		captureLlmGeneration: () => {},
		shutdown: async () => {},
	};
	return { analytics, lastException: () => exceptions.at(-1) };
};

const mean = (values: number[]) => {
	return values.reduce((sum, value) => sum + value, 0) / values.length;
};

export const evaluateSearchRelevance = async (
	{ database, embed, translate }: EvaluateDeps,
	{ catalog, entries }: EvalSet,
): Promise<RelevanceReport> => {
	const keepCatalogInStep = createKeepCatalogInStep({
		database,
		embed,
		translate,
	});
	const findIntentions = createFindIntentions({ database, embed });
	const { analytics, lastException } = collectExceptions();
	const keyById = new Map<string, string>();
	for (const { key, language, text } of catalog) {
		const intentionId = Bun.randomUUIDv7();
		keyById.set(intentionId, key);
		const published = await keepCatalogInStep(
			{
				type: "IntentionPublished",
				payload: {
					intentionId,
					text,
					language,
					publishedAt: new Date().toISOString(),
				},
			},
			analytics,
		);
		if (!published.ok)
			throw new Error(`could not project "${key}" into the Catalog`, {
				cause: lastException(),
			});
	}

	const visitorId = Bun.randomUUIDv7();
	const scores: EntryScore[] = [];
	for (const { text, language, relevant } of entries) {
		const found = await findIntentions(
			{ query: text, language, visitorId },
			analytics,
		);
		if (!found.ok)
			throw new Error(`could not embed the Entry "${text}"`, {
				cause: lastException(),
			});
		const ranked = found.value
			.slice(0, k)
			.map(({ intentionId }) => keyById.get(intentionId) ?? intentionId);
		scores.push({
			text,
			language,
			recall: recallAt(k, ranked, relevant),
			ranked,
		});
	}

	const recallIn = (language: Language) => {
		return mean(
			scores
				.filter((score) => score.language === language)
				.map((score) => score.recall),
		);
	};
	return {
		entries: scores,
		recall: {
			...(Object.fromEntries(
				languages.map((language) => [language, recallIn(language)]),
			) as Record<Language, number>),
			overall: mean(scores.map((score) => score.recall)),
		},
	};
};
