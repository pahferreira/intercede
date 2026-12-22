import {
	and,
	cosineDistance,
	count,
	eq,
	exists,
	inArray,
	lt,
	not,
	sql,
} from "drizzle-orm";
import type { Language } from "../../../intentions";
import type { Database } from "../../../platform/database";
import {
	type FoundIntention,
	type MostNeededIntention,
	maxSuggestions,
} from "../../domain/presentation";
import {
	type Candidate,
	candidatesPerSearch,
	unattendedPublishedBefore,
} from "../../domain/ranking";
import { catalog, commitments, suggestions } from "./schema";

type CatalogEntry = {
	intentionId: string;
	text: string;
	language: Language;
	embedding: number[];
	publishedAt: Date;
};

export const putInCatalog = async (database: Database, entry: CatalogEntry) => {
	const { intentionId, ...rest } = entry;
	await database
		.insert(catalog)
		.values(entry)
		.onConflictDoUpdate({ target: catalog.intentionId, set: rest });
};

export const removeFromCatalog = async (
	database: Database,
	intentionId: string,
) => {
	await database.delete(catalog).where(eq(catalog.intentionId, intentionId));
};

const isCommitted = (database: Database, visitorId?: string) => {
	return exists(
		database
			.select()
			.from(commitments)
			.where(
				and(
					eq(commitments.intentionId, catalog.intentionId),
					visitorId === undefined
						? undefined
						: eq(commitments.visitorId, visitorId),
				),
			),
	);
};

const isUnattended = (database: Database, now: Date) => {
	return and(
		lt(catalog.publishedAt, unattendedPublishedBefore(now)),
		not(isCommitted(database)),
	);
};

type CandidateSearch = {
	embedding: number[];
	language: Language;
	visitorId: string;
};

export const findCandidatesInCatalog = (
	database: Database,
	{ embedding, language, visitorId }: CandidateSearch,
): Promise<Candidate[]> => {
	const distance = cosineDistance(catalog.embedding, embedding);
	return database
		.select({
			intentionId: catalog.intentionId,
			text: catalog.text,
			similarity: sql<number>`1 - (${distance})`.mapWith(Number),
			alreadySuggested: exists(
				database
					.select()
					.from(suggestions)
					.where(
						and(
							eq(suggestions.visitorId, visitorId),
							eq(suggestions.intentionId, catalog.intentionId),
						),
					),
			).mapWith(Boolean),
			publishedAt: catalog.publishedAt,
			committed: isCommitted(database).mapWith(Boolean),
		})
		.from(catalog)
		.where(eq(catalog.language, language))
		.orderBy(distance)
		.limit(candidatesPerSearch);
};

type NeedSearch = {
	language: Language;
	now: Date;
	notCommittedBy?: string;
};

const findByNeedInCatalog = (
	database: Database,
	{ language, now, notCommittedBy }: NeedSearch,
): Promise<MostNeededIntention[]> => {
	const commitmentCount = count(commitments.intentionId);
	const unattended = isUnattended(database, now);
	return database
		.select({
			intentionId: catalog.intentionId,
			text: catalog.text,
			unattended: sql`${unattended}`.mapWith(Boolean),
		})
		.from(catalog)
		.leftJoin(commitments, eq(commitments.intentionId, catalog.intentionId))
		.where(
			and(
				eq(catalog.language, language),
				notCommittedBy === undefined
					? undefined
					: not(isCommitted(database, notCommittedBy)),
			),
		)
		.groupBy(catalog.intentionId)
		.orderBy(
			sql`case when ${unattended} then ${catalog.publishedAt} end nulls last`,
			commitmentCount,
			sql`random()`,
		)
		.limit(maxSuggestions);
};

export const findFallbackInCatalog = async (
	database: Database,
	language: Language,
	now: Date,
): Promise<FoundIntention[]> => {
	const found = await findByNeedInCatalog(database, { language, now });
	return found.map(({ intentionId, text }) => ({ intentionId, text }));
};

type MostNeededSearch = { language: Language; visitorId: string };

export const findMostNeededInCatalog = (
	database: Database,
	{ language, visitorId }: MostNeededSearch,
	now: Date,
) => {
	return findByNeedInCatalog(database, {
		language,
		now,
		notCommittedBy: visitorId,
	});
};

export const countUnattendedInCatalog = async (
	database: Database,
	intentionIds: string[],
	now: Date,
) => {
	if (intentionIds.length === 0) return 0;
	const [row] = await database
		.select({ unattended: count() })
		.from(catalog)
		.where(
			and(
				inArray(catalog.intentionId, intentionIds),
				isUnattended(database, now),
			),
		);
	return row?.unattended ?? 0;
};

export const countUnattendedAmongPublishedMoreThan7DaysAgo = async (
	database: Database,
	now: Date,
) => {
	const [row] = await database
		.select({
			publishedMoreThan7DaysAgo: count(),
			unattended: count(
				sql`case when ${isUnattended(database, now)} then 1 end`,
			),
		})
		.from(catalog)
		.where(lt(catalog.publishedAt, unattendedPublishedBefore(now)));
	return {
		publishedMoreThan7DaysAgo: row?.publishedMoreThan7DaysAgo ?? 0,
		unattended: row?.unattended ?? 0,
	};
};
