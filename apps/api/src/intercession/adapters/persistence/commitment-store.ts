import { and, countDistinct, eq, gt, inArray, sql } from "drizzle-orm";
import type { Database } from "../../../platform/database";
import type { Commitment, CommitmentBatch } from "../../domain/commitment";
import { suggestionWindowHours } from "../../domain/presentation";
import { hasNotAgedOut, isOriginal } from "./catalog-store";
import { catalog, commitments, suggestions } from "./schema";

export const findCommittable = (
	database: Database,
	{ visitorId, intentionIds }: CommitmentBatch,
): Promise<Commitment[]> => {
	return database
		.selectDistinct({ intentionId: catalog.intentionId, text: catalog.text })
		.from(catalog)
		.innerJoin(
			suggestions,
			and(
				eq(suggestions.intentionId, catalog.intentionId),
				eq(suggestions.visitorId, visitorId),
				gt(
					suggestions.suggestedAt,
					sql`now() - make_interval(hours => ${suggestionWindowHours})`,
				),
			),
		)
		.where(
			and(
				inArray(catalog.intentionId, intentionIds),
				isOriginal,
				hasNotAgedOut,
			),
		);
};

export const recordCommitments = async (
	database: Database,
	{ visitorId, intentionIds }: CommitmentBatch,
) => {
	await database
		.insert(commitments)
		.values(intentionIds.map((intentionId) => ({ visitorId, intentionId })))
		.onConflictDoNothing();
};

export const countCommittedVisitors = async (
	database: Database,
	intentionId: string,
) => {
	const [counted] = await database
		.select({ visitors: countDistinct(commitments.visitorId) })
		.from(commitments)
		.where(eq(commitments.intentionId, intentionId));
	return counted?.visitors ?? 0;
};
