import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import { findUntranslatedInCatalog } from "../adapters/persistence/catalog-store";
import type { Embed } from "./embed";
import { createProjectIntoCatalog } from "./project-into-catalog";
import type { Translate } from "./translate";

type BackfillTranslationsDeps = {
	database: Database;
	embed: Embed;
	translate: Translate;
};

export const createBackfillTranslations = (deps: BackfillTranslationsDeps) => {
	const projectIntoCatalog = createProjectIntoCatalog(deps);
	return async (analytics: Analytics) => {
		const untranslated = await findUntranslatedInCatalog(deps.database);
		let translated = 0;
		for (const original of untranslated) {
			const projected = await projectIntoCatalog.translation(
				original,
				analytics,
			);
			if (projected.ok) translated += 1;
		}
		return { translated, failed: untranslated.length - translated };
	};
};
