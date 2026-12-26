import type { Language } from "../../intentions";
import type { Database } from "../../platform/database";
import { findMostNeededInCatalog } from "../adapters/persistence/catalog-store";
import { recordSuggestions } from "../adapters/persistence/suggestion-store";
import type { MostNeededIntention } from "../domain/presentation";

type MostNeededRequest = { language: Language; visitorId: string };

export type SuggestMostNeeded = (
	request: MostNeededRequest,
) => Promise<MostNeededIntention[]>;

type SuggestMostNeededDeps = { database: Database };

export const createSuggestMostNeeded = ({
	database,
}: SuggestMostNeededDeps): SuggestMostNeeded => {
	return async ({ language, visitorId }) => {
		const mostNeeded = await findMostNeededInCatalog(
			database,
			{ language, visitorId },
			new Date(),
		);
		await recordSuggestions(
			database,
			visitorId,
			mostNeeded.map((intention) => intention.intentionId),
		);
		return mostNeeded;
	};
};
