import type { Analytics } from "../../platform/analytics-port";
import { findUntranslatedInCatalog } from "../adapters/persistence/catalog-store";
import {
	createProjectIntoCatalog,
	type ProjectIntoCatalogDeps,
} from "./project-into-catalog";

export const createBackfillTranslations = (deps: ProjectIntoCatalogDeps) => {
	const projectIntoCatalog = createProjectIntoCatalog(deps);
	return async (analytics: Analytics) => {
		const untranslated = await findUntranslatedInCatalog(deps.database);
		let translated = 0;
		let failed = 0;
		for (const intention of untranslated) {
			const projected = await projectIntoCatalog.translation(
				intention,
				analytics,
			);
			if (!projected.ok) failed += 1;
			else if (projected.value.stored) translated += 1;
		}
		return { translated, failed };
	};
};
