import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../../../platform/database";
import type { IntentionEvent } from "../../domain/intention-event";
import { outbox } from "./schema";

export type ClaimedEvent = { id: string; event: IntentionEvent };

type ClaimOptions = { leaseSeconds: number; attemptLimit: number };

// An Intention with any pending row this sweep did not lock is skipped whole, so its events stay in order (ADR-0005).
export const claimPendingEvents = async (
	database: Database,
	{ leaseSeconds, attemptLimit }: ClaimOptions,
): Promise<ClaimedEvent[]> => {
	const rows = await database.execute<{
		id: string;
		type: IntentionEvent["type"];
		payload: IntentionEvent["payload"];
	}>(sql`
		with candidates as materialized (
			select id, payload->>'intentionId' as intention_id
			from intentions.outbox
			where processed_at is null
				and (claimed_until is null or claimed_until < now())
				and attempts < ${attemptLimit}
			for update skip locked
		),
		claimable as (
			select candidate.id
			from candidates candidate
			where not exists (
				select 1 from intentions.outbox other
				where other.processed_at is null
					and other.payload->>'intentionId' = candidate.intention_id
					and other.id not in (select id from candidates)
			)
		),
		claimed as (
			update intentions.outbox
			set claimed_until = now() + make_interval(secs => ${leaseSeconds})
			from claimable
			where outbox.id = claimable.id
			returning outbox.id, outbox.type, outbox.payload, outbox.occurred_at
		)
		select id, type, payload from claimed order by occurred_at, id
	`);
	return rows.map((row) => ({
		id: row.id,
		event: { type: row.type, payload: row.payload } as IntentionEvent,
	}));
};

export const recordAttempt = async (
	database: Database,
	id: string,
): Promise<number> => {
	const [attempted] = await database
		.update(outbox)
		.set({ attempts: sql`${outbox.attempts} + 1` })
		.where(eq(outbox.id, id))
		.returning({ attempts: outbox.attempts });
	if (!attempted) throw new Error(`outbox event ${id} is missing`);
	return attempted.attempts;
};

export const markProcessed = async (database: Database, id: string) => {
	await database
		.update(outbox)
		.set({ processedAt: new Date(), claimedUntil: null })
		.where(eq(outbox.id, id));
};

export const releaseClaims = async (database: Database, ids: string[]) => {
	if (ids.length === 0) return;
	await database
		.update(outbox)
		.set({ claimedUntil: null })
		.where(and(inArray(outbox.id, ids), isNull(outbox.processedAt)));
};
