import { expect, spyOn, test } from "bun:test";
import { sql } from "drizzle-orm";
import type { PostHogOptions } from "posthog-node";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import { createTestSweep, createTestSweeperHandler } from "../../test/sweep";
import { type Embed, embeddingDimensions } from "../intercession";
import { createPostHogAnalytics } from "../platform/analytics";
import { claimPendingEvents } from "./adapters/persistence/outbox-store";
import { outboxAttemptLimit } from "./application/drain-outbox";

const embeds: Embed = async (text) => {
	return {
		ok: true,
		value: Array.from({ length: embeddingDimensions }, (_, index) =>
			index === text.length ? 1 : 0,
		),
	};
};

const embeddingUnavailable: Embed = async () => {
	return { ok: false, error: { kind: "embedding_unavailable" } };
};

const publish = async (text: string) => {
	const app = createTestApp({
		moderate: async () => ({
			ok: true,
			value: { publishable: true, language: "en" },
		}),
	});
	const response = await app.request("/api/intentions", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ text, turnstileToken: "turnstile-token" }),
	});
	expect(response.status).toBe(201);
};

const quietly = async (run: () => Promise<unknown>) => {
	const info = spyOn(console, "info").mockImplementation(() => {});
	try {
		await run();
	} finally {
		info.mockRestore();
	}
};

const quietlyFailing = async (run: () => Promise<unknown>) => {
	await quietly(() => run().catch(() => {}));
};

const outboxRows = async () => {
	return [
		...(await testDatabase().execute<{
			id: string;
			type: string;
			intention_id: string;
			attempts: number;
			processed: boolean;
			claimed: boolean;
		}>(
			sql`select id, type, payload->>'intentionId' as intention_id, attempts,
					processed_at is not null as processed, claimed_until is not null as claimed
				from intentions.outbox order by occurred_at, id`,
		)),
	];
};

const onlyIntention = async () => {
	const [row] = await outboxRows();
	if (!row) throw new Error("no Intention was published");
	return row.intention_id;
};

const archiveLater = async (intentionId: string) => {
	await testDatabase().execute(
		sql`insert into intentions.outbox (type, payload, occurred_at)
			values ('IntentionArchived', ${JSON.stringify({ intentionId })}::jsonb, now() + interval '1 day')`,
	);
};

const expireClaims = async () => {
	await testDatabase().execute(
		sql`update intentions.outbox set claimed_until = now() - interval '1 second'
			where claimed_until is not null`,
	);
};

const fakePostHogServer = () => {
	const requests: string[] = [];
	const fetch: NonNullable<PostHogOptions["fetch"]> = async (
		_url,
		{ body },
	) => {
		const bytes = new Uint8Array(await new Response(body).arrayBuffer());
		requests.push(
			typeof body === "string"
				? body
				: new TextDecoder().decode(Bun.gunzipSync(bytes)),
		);
		return { status: 200, text: async () => "{}", json: async () => ({}) };
	};
	const exceptions = () => {
		return requests
			.flatMap(
				(body) =>
					(
						JSON.parse(body) as {
							batch: { event: string; properties: Record<string, unknown> }[];
						}
					).batch,
			)
			.filter(({ event }) => event === "$exception")
			.map(({ properties }) => ({
				type: (properties.$exception_list as { type: string }[])[0]?.type,
				properties,
			}));
	};
	return {
		requests,
		exceptions,
		openAnalytics: createPostHogAnalytics({
			key: "phc_test",
			host: "https://posthog.test",
			fetch,
		}),
	};
};

test("a sweep that dies after claiming leaves its events for a later sweep once the lease runs out", async () => {
	await publish("For my brother's new job");
	await claimPendingEvents(testDatabase(), {
		leaseSeconds: 120,
		attemptLimit: outboxAttemptLimit,
	});
	const embedded: string[] = [];
	const recordsEmbeds: Embed = async (text, analytics) => {
		embedded.push(text);
		return embeds(text, analytics);
	};

	await quietly(createTestSweep({ embed: recordsEmbeds }));
	expect(embedded).toEqual([]);

	await expireClaims();
	await quietly(createTestSweep({ embed: recordsEmbeds }));
	expect(embedded).toEqual(["For my brother's new job"]);
	expect((await outboxRows()).map(({ processed }) => processed)).toEqual([
		true,
	]);
});

test("no event of an Intention is dispatched while another sweep holds one of them, and then they go in order", async () => {
	await publish("For my brother's new job");
	const intentionId = await onlyIntention();
	await claimPendingEvents(testDatabase(), {
		leaseSeconds: 120,
		attemptLimit: outboxAttemptLimit,
	});
	await archiveLater(intentionId);
	const embedded: string[] = [];
	const recordsEmbeds: Embed = async (text, analytics) => {
		embedded.push(text);
		return embeds(text, analytics);
	};

	await quietly(createTestSweep({ embed: recordsEmbeds }));
	expect((await outboxRows()).map(({ processed }) => processed)).toEqual([
		false,
		false,
	]);

	await expireClaims();
	await quietly(createTestSweep({ embed: recordsEmbeds }));
	expect(embedded).toEqual(["For my brother's new job"]);
	expect(
		(await outboxRows()).map(({ type, processed }) => ({ type, processed })),
	).toEqual([
		{ type: "IntentionPublished", processed: true },
		{ type: "IntentionArchived", processed: true },
	]);
	expect(
		await testDatabase().execute(sql`select 1 from intercession.catalog`),
	).toHaveLength(0);
});

test("a failed event's claim is released, so the next sweep retries it", async () => {
	await publish("For my brother's new job");

	await quietly(createTestSweep({ embed: embeddingUnavailable }));
	expect(
		(await outboxRows()).map(({ attempts, claimed }) => ({
			attempts,
			claimed,
		})),
	).toEqual([{ attempts: 1, claimed: false }]);

	await quietly(createTestSweep({ embed: embeds }));
	expect((await outboxRows()).map(({ processed }) => processed)).toEqual([
		true,
	]);
});

test("an event that always fails is attempted the limit number of times, then skipped with its Intention's later events", async () => {
	await publish("For my brother's new job");
	await archiveLater(await onlyIntention());
	let embeddings = 0;
	const alwaysFails: Embed = async (text, analytics) => {
		embeddings++;
		return embeddingUnavailable(text, analytics);
	};

	for (let sweep = 0; sweep < outboxAttemptLimit + 2; sweep++) {
		await quietlyFailing(createTestSweeperHandler({ embed: alwaysFails }));
	}

	expect(embeddings).toBe(outboxAttemptLimit);
	expect(
		(await outboxRows()).map(({ type, attempts, processed }) => ({
			type,
			attempts,
			processed,
		})),
	).toEqual([
		{
			type: "IntentionPublished",
			attempts: outboxAttemptLimit,
			processed: false,
		},
		{ type: "IntentionArchived", attempts: 0, processed: false },
	]);
});

test("the sweeper handler succeeds once the only pending event is past the attempt limit", async () => {
	await publish("For my brother's new job");
	await testDatabase().execute(
		sql`update intentions.outbox set attempts = ${outboxAttemptLimit - 1}`,
	);

	await expect(
		quietly(createTestSweeperHandler({ embed: embeddingUnavailable })),
	).resolves.toBeUndefined();
	await expect(
		quietly(createTestSweeperHandler({ embed: embeddingUnavailable })),
	).resolves.toBeUndefined();
});

test("reaching the attempt limit sends one stuck Intention exception to PostHog, without the Intention's text", async () => {
	await publish("For my brother's new job");
	const intentionId = await onlyIntention();
	const [event] = await outboxRows();
	const posthog = fakePostHogServer();

	for (let sweep = 0; sweep < outboxAttemptLimit + 2; sweep++) {
		await quietlyFailing(
			createTestSweeperHandler({
				embed: embeddingUnavailable,
				openAnalytics: posthog.openAnalytics,
			}),
		);
	}

	const stuck = posthog
		.exceptions()
		.filter(({ type }) => type === "StuckIntentionError");
	expect(stuck).toHaveLength(1);
	expect(stuck[0]?.properties).toMatchObject({
		eventId: event?.id,
		eventType: "IntentionPublished",
		intentionId,
	});
	expect(posthog.requests.join()).not.toContain("brother");
});

test("events left pending are sent to PostHog with their count and ids, without the Intention's text", async () => {
	await publish("For my brother's new job");
	const [event] = await outboxRows();
	const posthog = fakePostHogServer();

	await expect(
		quietly(
			createTestSweeperHandler({
				embed: embeddingUnavailable,
				openAnalytics: posthog.openAnalytics,
			}),
		),
	).rejects.toThrow("1 event left pending");

	expect(posthog.exceptions()).toEqual([
		{
			type: "EventsLeftPendingError",
			properties: expect.objectContaining({
				pending: 1,
				eventIds: [event?.id],
			}),
		},
	]);
	expect(posthog.requests.join()).not.toContain("brother");
});
