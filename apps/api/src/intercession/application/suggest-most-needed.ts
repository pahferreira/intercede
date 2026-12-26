import type { Language } from "../../intentions";
import type { Database } from "../../platform/database";
import type { ConsumeRateLimit } from "../../platform/rate-limit-port";
import type { Result } from "../../platform/result";
import { findMostNeededInCatalog } from "../adapters/persistence/catalog-store";
import { recordSuggestions } from "../adapters/persistence/suggestion-store";
import type { MostNeededIntention } from "../domain/presentation";

type MostNeededRequest = { language: Language; visitorId: string };

export type SuggestMostNeeded = (
	request: MostNeededRequest,
) => Promise<Result<MostNeededIntention[], { kind: "limit_reached" }>>;

type SuggestMostNeededDeps = {
	database: Database;
	consumeMostNeeded: ConsumeRateLimit;
};

export const createSuggestMostNeeded = ({
	database,
	consumeMostNeeded,
}: SuggestMostNeededDeps): SuggestMostNeeded => {
	return async ({ language, visitorId }) => {
		if (!(await consumeMostNeeded(visitorId))) {
			return { ok: false, error: { kind: "limit_reached" } };
		}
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
		return { ok: true, value: mostNeeded };
	};
};
