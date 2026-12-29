import type { Database } from "../../platform/database";
import type { Result } from "../../platform/result";
import {
	claimPendingEvents,
	markProcessed,
	recordAttempt,
	releaseClaims,
} from "../adapters/persistence/outbox-store";
import type { IntentionEvent } from "../domain/intention-event";

export const outboxAttemptLimit = 5;
const outboxLeaseSeconds = 120;

type DispatchIntentionEvent = (
	event: IntentionEvent,
) => Promise<Result<void, unknown>>;

type StuckEvent = {
	id: string;
	type: IntentionEvent["type"];
	intentionId: string;
};

type OutboxDrain = {
	dispatched: number;
	pending: string[];
	stuck: StuckEvent[];
};

type DrainOutbox = (dispatch: DispatchIntentionEvent) => Promise<OutboxDrain>;

export const createDrainOutbox =
	(database: Database): DrainOutbox =>
	async (dispatch) => {
		const claimed = await claimPendingEvents(database, {
			leaseSeconds: outboxLeaseSeconds,
			attemptLimit: outboxAttemptLimit,
		});
		const heldIntentions = new Set<string>();
		const processed = new Set<string>();
		const stuck: StuckEvent[] = [];
		try {
			for (const { id, event } of claimed) {
				const { intentionId } = event.payload;
				if (heldIntentions.has(intentionId)) continue;
				const attempts = await recordAttempt(database, id);
				const outcome = await dispatch(event);
				if (!outcome.ok) {
					heldIntentions.add(intentionId);
					if (attempts >= outboxAttemptLimit) {
						stuck.push({ id, type: event.type, intentionId });
					}
					continue;
				}
				await markProcessed(database, id);
				processed.add(id);
			}
		} finally {
			await releaseClaims(
				database,
				claimed.map(({ id }) => id).filter((id) => !processed.has(id)),
			);
		}
		const stuckIntentions = new Set(stuck.map((event) => event.intentionId));
		return {
			dispatched: processed.size,
			pending: claimed
				.filter(
					({ id, event }) =>
						!processed.has(id) &&
						!stuckIntentions.has(event.payload.intentionId),
				)
				.map(({ id }) => id),
			stuck,
		};
	};
