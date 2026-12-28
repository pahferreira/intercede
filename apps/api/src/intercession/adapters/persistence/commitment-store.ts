import { and, countDistinct, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "../../../platform/database";
import type { Commitment, CommitmentBatch } from "../../domain/commitment";
import { suggestionWindowHours } from "../../domain/presentation";
import { visitorHistoryKeptDays } from "../../domain/visitor-history";
import { hasNotAgedOut, isOriginal } from "./catalog-store";
import { catalog, commitmentCounts, commitments, suggestions } from "./schema";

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
	// Relies on READ COMMITTED: under REPEATABLE READ the snapshot is taken at findCommittable, before this lock, and the guard stops working.
	await database.execute(
		sql`select pg_advisory_xact_lock(hashtext(${visitorId}))`,
	);
	const earlier = await database
		.selectDistinct({ intentionId: commitments.intentionId })
		.from(commitments)
		.where(
			and(
				eq(commitments.visitorId, visitorId),
				inArray(commitments.intentionId, intentionIds),
			),
		);
	const recorded = await database
		.insert(commitments)
		.values(intentionIds.map((intentionId) => ({ visitorId, intentionId })))
		.onConflictDoNothing()
		.returning({ intentionId: commitments.intentionId });
	const committedBefore = new Set(earlier.map((row) => row.intentionId));
	const firstTime = recorded.filter(
		(row) => !committedBefore.has(row.intentionId),
	);
	if (firstTime.length === 0) return;
	await database
		.insert(commitmentCounts)
		.values(
			firstTime
				.map(({ intentionId }) => ({ intentionId, intercessors: 1 }))
				.sort((a, b) => (a.intentionId < b.intentionId ? -1 : 1)),
		)
		.onConflictDoUpdate({
			target: commitmentCounts.intentionId,
			set: { intercessors: sql`${commitmentCounts.intercessors} + 1` },
		});
};

export const readPrayerCount = async (
	database: Database,
	intentionId: string,
) => {
	const stored = database
		.select({ intercessors: commitmentCounts.intercessors })
		.from(commitmentCounts)
		.where(eq(commitmentCounts.intentionId, intentionId));
	const live = database
		.select({ visitors: countDistinct(commitments.visitorId) })
		.from(commitments)
		.where(eq(commitments.intentionId, intentionId));
	const [counted] = await database.execute<{ intercessors: number }>(
		sql`select greatest(coalesce((${stored}), 0), (${live}))::int as intercessors`,
	);
	return counted?.intercessors ?? 0;
};

export const recountPrayerCounts = (database: Database) => {
	return database.transaction(async (tx) => {
		await tx.execute(sql`
			with live as (
				select committed.intention_id, count(distinct committed.visitor_id)::int as visitors
				from intercession.commitments as committed
				where exists (
					select 1 from intercession.commitment_counts as stored
					where stored.intention_id = committed.intention_id
				)
				group by committed.intention_id
			),
			short as (
				select stored.intention_id, live.visitors
				from intercession.commitment_counts as stored
				join live on live.intention_id = stored.intention_id
				where stored.intercessors < live.visitors
				order by stored.intention_id
				for update of stored
			)
			update intercession.commitment_counts as stored
			set intercessors = greatest(stored.intercessors, short.visitors)
			from short
			where stored.intention_id = short.intention_id
		`);
		await tx.execute(sql`
			insert into intercession.commitment_counts (intention_id, intercessors)
			select intention_id, count(distinct visitor_id)
			from intercession.commitments as committed
			where not exists (
				select 1 from intercession.commitment_counts as stored
				where stored.intention_id = committed.intention_id
			)
			group by intention_id
			order by intention_id
			on conflict (intention_id) do nothing
		`);
	});
};

export const removeAgedCommitments = async (database: Database) => {
	const removed = await database
		.delete(commitments)
		.where(
			lt(
				commitments.committedAt,
				sql`now() - make_interval(days => ${visitorHistoryKeptDays})`,
			),
		);
	return removed.count;
};
