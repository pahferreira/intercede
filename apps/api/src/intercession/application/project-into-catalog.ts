import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import {
	type CatalogEntry,
	putInCatalog,
} from "../adapters/persistence/catalog-store";
import type { Embed, EmbeddingUnavailable } from "./embed";
import type { Translate, TranslationUnavailable } from "./translate";

type Original = Pick<
	CatalogEntry,
	"intentionId" | "text" | "language" | "publishedAt"
>;

type Projected = Promise<
	Result<void, EmbeddingUnavailable | TranslationUnavailable>
>;

type ProjectIntoCatalogDeps = {
	database: Database;
	embed: Embed;
	translate: Translate;
};

export const createProjectIntoCatalog = ({
	database,
	embed,
	translate,
}: ProjectIntoCatalogDeps) => {
	const project = async (
		entry: Omit<CatalogEntry, "embedding">,
		analytics: Analytics,
	): Projected => {
		const embedding = await embed(entry.text, analytics);
		if (!embedding.ok) return embedding;
		await putInCatalog(database, { ...entry, embedding: embedding.value });
		return { ok: true, value: undefined };
	};
	return {
		original: (original: Original, analytics: Analytics) => {
			return project({ ...original, original: true }, analytics);
		},
		translation: async (
			original: Original,
			analytics: Analytics,
		): Projected => {
			const translation = await translate(original.text, analytics);
			if (!translation.ok) return translation;
			return project(
				{
					...original,
					text: translation.value,
					language: "en",
					original: false,
				},
				analytics,
			);
		},
	};
};
