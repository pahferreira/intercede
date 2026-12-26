import {
	and,
	cosineDistance,
	count,
	desc,
	eq,
	exists,
	gte,
	inArray,
	lt,
	not,
	sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { archivedAfterDays, type Language } from "../../../intentions";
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
import { translated } from "../../domain/translation";
import { catalog, commitments, suggestions } from "./schema";

export type CatalogEntry = {
	intentionId: string;
	text: string;
	language: Language;
	original: boolean;
	embedding: number[];
	publishedAt: Date;
};

export const isOriginal = eq(catalog.original, true);

export const hasNotAgedOut = gte(
	catalog.publishedAt,
	sql`now() - make_interval(days => ${archivedAfterDays})`,
);

const hasNotAgedOutAt = (now: Date) => {
	return gte(
		catalog.publishedAt,
		new Date(now.getTime() - archivedAfterDays * 24 * 60 * 60 * 1000),
	);
};

export const putInCatalog = async (database: Database, entry: CatalogEntry) => {
	const { intentionId, language, ...rest } = entry;
	await database
		.insert(catalog)
		.values(entry)
		.onConflictDoUpdate({
			target: [catalog.intentionId, catalog.language],
			set: rest,
		});
};

const lockOriginal = async (database: Database, intentionId: string) => {
	const locked = await database
		.select({ intentionId: catalog.intentionId })
		.from(catalog)
		.where(and(eq(catalog.intentionId, intentionId), isOriginal))
		.for("update");
	return locked.length > 0;
};

export const putTranslationInCatalog = (
	database: Database,
	translation: CatalogEntry,
) => {
	return database.transaction(async (tx) => {
		if (!(await lockOriginal(tx, translation.intentionId))) return false;
		await putInCatalog(tx, translation);
		return true;
	});
};

export const removeFromCatalog = async (
	database: Database,
	intentionId: string,
) => {
	await database.transaction(async (tx) => {
		// Waits for an in-flight Translation write, so the delete sees its row.
		await lockOriginal(tx, intentionId);
		await tx.delete(catalog).where(eq(catalog.intentionId, intentionId));
	});
};

export const findUntranslatedInCatalog = (database: Database) => {
	const translation = alias(catalog, "translation");
	return database
		.select({
			intentionId: catalog.intentionId,
			text: catalog.text,
			language: catalog.language,
			publishedAt: catalog.publishedAt,
		})
		.from(catalog)
		.where(
			and(
				eq(catalog.language, translated.from),
				isOriginal,
				hasNotAgedOut,
				not(
					exists(
						database
							.select()
							.from(translation)
							.where(
								and(
									eq(translation.intentionId, catalog.intentionId),
									eq(translation.language, translated.into),
								),
							),
					),
				),
			),
		)
		.orderBy(catalog.publishedAt);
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

const originals = alias(catalog, "originals");

type MaybeTranslation = {
	original: string | null;
	translatedFrom: Language | null;
};

const withOriginal = <Row extends MaybeTranslation>({
	original,
	translatedFrom,
	...rest
}: Row) => {
	return original !== null && translatedFrom !== null
		? { ...rest, original, translatedFrom }
		: rest;
};

const originalOfTranslation = and(
	eq(originals.intentionId, catalog.intentionId),
	eq(originals.original, true),
	not(isOriginal),
);

type CandidateSearch = {
	embedding: number[];
	language: Language;
	visitorId: string;
	translations: boolean;
};

export const findCandidatesInCatalog = async (
	database: Database,
	{ embedding, language, visitorId, translations }: CandidateSearch,
): Promise<Candidate[]> => {
	const distance = cosineDistance(catalog.embedding, embedding);
	const rows = await database
		.select({
			intentionId: catalog.intentionId,
			text: catalog.text,
			original: originals.text,
			translatedFrom: originals.language,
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
		.leftJoin(originals, originalOfTranslation)
		.where(
			and(
				eq(catalog.language, language),
				eq(catalog.original, !translations),
				hasNotAgedOut,
			),
		)
		.orderBy(distance)
		.limit(candidatesPerSearch);
	return rows.map(withOriginal);
};

type NeedSearch = {
	language: Language;
	now: Date;
	notCommittedBy?: string;
	originalsFirst?: boolean;
};

const findByNeedInCatalog = async (
	database: Database,
	{ language, now, notCommittedBy, originalsFirst = false }: NeedSearch,
): Promise<MostNeededIntention[]> => {
	const commitmentCount = count(commitments.intentionId);
	const unattended = isUnattended(database, now);
	const byNeed = [
		sql`case when ${unattended} then ${catalog.publishedAt} end nulls last`,
		commitmentCount,
		sql`random()`,
	];
	const rows = await database
		.select({
			intentionId: catalog.intentionId,
			text: catalog.text,
			original: originals.text,
			translatedFrom: originals.language,
			unattended: sql`${unattended}`.mapWith(Boolean),
		})
		.from(catalog)
		.leftJoin(originals, originalOfTranslation)
		.leftJoin(commitments, eq(commitments.intentionId, catalog.intentionId))
		.where(
			and(
				eq(catalog.language, language),
				hasNotAgedOut,
				notCommittedBy === undefined
					? undefined
					: not(isCommitted(database, notCommittedBy)),
			),
		)
		.groupBy(
			catalog.intentionId,
			catalog.language,
			originals.intentionId,
			originals.language,
		)
		.orderBy(...(originalsFirst ? [desc(catalog.original), ...byNeed] : byNeed))
		.limit(maxSuggestions);
	return rows.map(withOriginal);
};

export const findFallbackInCatalog = async (
	database: Database,
	language: Language,
	now: Date,
): Promise<FoundIntention[]> => {
	const found = await findByNeedInCatalog(database, {
		language,
		now,
		originalsFirst: true,
	});
	return found.map(({ unattended, ...intention }) => intention);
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
				isOriginal,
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
		.where(
			and(
				lt(catalog.publishedAt, unattendedPublishedBefore(now)),
				isOriginal,
				hasNotAgedOutAt(now),
			),
		);
	return {
		publishedMoreThan7DaysAgo: row?.publishedMoreThan7DaysAgo ?? 0,
		unattended: row?.unattended ?? 0,
	};
};
