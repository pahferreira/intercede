import type { IntentionEvent } from "../../intentions";
import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import {
	type CatalogEntry,
	putInCatalog,
	removeFromCatalog,
} from "../adapters/persistence/catalog-store";
import type { Embed, EmbeddingUnavailable } from "./embed";
import type { Translate, TranslationUnavailable } from "./translate";

type KeepCatalogInStep = (
	event: IntentionEvent,
	analytics: Analytics,
) => Promise<Result<void, EmbeddingUnavailable | TranslationUnavailable>>;

type KeepCatalogInStepDeps = {
	database: Database;
	embed: Embed;
	translate: Translate;
};

export const createKeepCatalogInStep =
	({ database, embed, translate }: KeepCatalogInStepDeps): KeepCatalogInStep =>
	async (event, analytics) => {
		switch (event.type) {
			case "IntentionArchived":
				await removeFromCatalog(database, event.payload.intentionId);
				return { ok: true, value: undefined };
			case "IntentionPublished": {
				const { intentionId, text, language } = event.payload;
				const publishedAt = new Date(event.payload.publishedAt);
				const project = async (
					entry: Pick<CatalogEntry, "text" | "language" | "original">,
				) => {
					const embedding = await embed(entry.text, analytics);
					if (!embedding.ok) return embedding;
					await putInCatalog(database, {
						...entry,
						intentionId,
						embedding: embedding.value,
						publishedAt,
					});
					return { ok: true as const, value: undefined };
				};
				const projected = await project({ text, language, original: true });
				if (!projected.ok || language !== "pt") return projected;
				const translation = await translate(text, analytics);
				if (!translation.ok) return translation;
				return project({
					text: translation.value,
					language: "en",
					original: false,
				});
			}
		}
	};
