import type { IntentionEvent } from "../../intentions";
import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import { removeFromCatalog } from "../adapters/persistence/catalog-store";
import type { Embed, EmbeddingUnavailable } from "./embed";
import { createProjectIntoCatalog } from "./project-into-catalog";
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

export const createKeepCatalogInStep = (
	deps: KeepCatalogInStepDeps,
): KeepCatalogInStep => {
	const projectIntoCatalog = createProjectIntoCatalog(deps);
	return async (event, analytics) => {
		switch (event.type) {
			case "IntentionArchived":
				await removeFromCatalog(deps.database, event.payload.intentionId);
				return { ok: true, value: undefined };
			case "IntentionPublished": {
				const { intentionId, text, language } = event.payload;
				const original = {
					intentionId,
					text,
					language,
					publishedAt: new Date(event.payload.publishedAt),
				};
				const projected = await projectIntoCatalog.original(
					original,
					analytics,
				);
				if (!projected.ok || language !== "pt") return projected;
				return projectIntoCatalog.translation(original, analytics);
			}
		}
	};
};
