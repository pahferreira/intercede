import type { IntentionEvent } from "../../intentions";
import type { Analytics } from "../../platform/analytics-port";
import type { Result } from "../../platform/result";
import { removeFromCatalog } from "../adapters/persistence/catalog-store";
import { translated } from "../domain/translation";
import type { EmbeddingUnavailable } from "./embed";
import {
	createProjectIntoCatalog,
	type ProjectIntoCatalogDeps,
} from "./project-into-catalog";
import type { TranslationUnavailable } from "./translate";

type KeepCatalogInStep = (
	event: IntentionEvent,
	analytics: Analytics,
) => Promise<Result<void, EmbeddingUnavailable | TranslationUnavailable>>;

export const createKeepCatalogInStep = (
	deps: ProjectIntoCatalogDeps,
): KeepCatalogInStep => {
	const projectIntoCatalog = createProjectIntoCatalog(deps);
	return async (event, analytics) => {
		switch (event.type) {
			case "IntentionArchived":
				await removeFromCatalog(deps.database, event.payload.intentionId);
				return { ok: true, value: undefined };
			case "IntentionPublished": {
				const { intentionId, text, language } = event.payload;
				const intention = {
					intentionId,
					text,
					language,
					publishedAt: new Date(event.payload.publishedAt),
				};
				const projected = await projectIntoCatalog.original(
					intention,
					analytics,
				);
				if (!projected.ok || language !== translated.from) return projected;
				const translation = await projectIntoCatalog.translation(
					intention,
					analytics,
				);
				if (!translation.ok) return translation;
				return { ok: true, value: undefined };
			}
		}
	};
};
