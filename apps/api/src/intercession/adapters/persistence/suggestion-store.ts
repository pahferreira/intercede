import { lt, sql } from "drizzle-orm";
import type { Database } from "../../../platform/database";
import { visitorHistoryKeptDays } from "../../domain/visitor-history";
import { suggestions } from "./schema";

export const recordSuggestions = async (
	database: Database,
	visitorId: string,
	intentionIds: string[],
) => {
	if (intentionIds.length === 0) return;
	await database
		.insert(suggestions)
		.values(intentionIds.map((intentionId) => ({ visitorId, intentionId })));
};

export const removeAgedSuggestions = async (database: Database) => {
	const removed = await database
		.delete(suggestions)
		.where(
			lt(
				suggestions.suggestedAt,
				sql`now() - make_interval(days => ${visitorHistoryKeptDays})`,
			),
		)
		.returning({ visitorId: suggestions.visitorId });
	return removed.length;
};
