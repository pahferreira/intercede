import type { IntentionEvent } from "../../intentions";
import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import {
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
				const embedding = await embed(text, analytics);
				if (!embedding.ok) return embedding;
				await putInCatalog(database, {
					intentionId,
					text,
					language,
					original: true,
					embedding: embedding.value,
					publishedAt,
				});
				if (language !== "pt") return { ok: true, value: undefined };
				const translation = await translate(text, analytics);
				if (!translation.ok) return translation;
				const translationEmbedding = await embed(translation.value, analytics);
				if (!translationEmbedding.ok) return translationEmbedding;
				await putInCatalog(database, {
					intentionId,
					text: translation.value,
					language: "en",
					original: false,
					embedding: translationEmbedding.value,
					publishedAt,
				});
				return { ok: true, value: undefined };
			}
		}
	};
