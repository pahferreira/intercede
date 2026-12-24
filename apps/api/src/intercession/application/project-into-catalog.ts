import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import {
	type CatalogEntry,
	putInCatalog,
	putTranslationInCatalog,
} from "../adapters/persistence/catalog-store";
import { translated } from "../domain/translation";
import type { Embed, EmbeddingUnavailable } from "./embed";
import type { Translate, TranslationUnavailable } from "./translate";

export type PublishedIntention = Pick<
	CatalogEntry,
	"intentionId" | "text" | "language" | "publishedAt"
>;

type ProjectionFailure = EmbeddingUnavailable | TranslationUnavailable;

export type ProjectIntoCatalogDeps = {
	database: Database;
	embed: Embed;
	translate: Translate;
};

export const createProjectIntoCatalog = ({
	database,
	embed,
	translate,
}: ProjectIntoCatalogDeps) => {
	return {
		original: async (
			intention: PublishedIntention,
			analytics: Analytics,
		): Promise<Result<void, ProjectionFailure>> => {
			const embedding = await embed(intention.text, analytics);
			if (!embedding.ok) return embedding;
			await putInCatalog(database, {
				...intention,
				original: true,
				embedding: embedding.value,
			});
			return { ok: true, value: undefined };
		},
		translation: async (
			intention: PublishedIntention,
			analytics: Analytics,
		): Promise<Result<{ stored: boolean }, ProjectionFailure>> => {
			const translation = await translate(intention.text, analytics);
			if (!translation.ok) return translation;
			const embedding = await embed(translation.value, analytics);
			if (!embedding.ok) return embedding;
			const stored = await putTranslationInCatalog(database, {
				...intention,
				text: translation.value,
				language: translated.into,
				original: false,
				embedding: embedding.value,
			});
			return { ok: true, value: { stored } };
		},
	};
};
