import { expect, spyOn, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import { createTestSweep, createTestSweeperHandler } from "../../test/sweep";
import { createArchiveAgedOut, type Language } from "../intentions";
import { recordCommitments } from "./adapters/persistence/commitment-store";
import { catalog } from "./adapters/persistence/schema";
import { type Embed, embeddingDimensions } from "./application/embed";
import type { Translate } from "./application/translate";

const embeddingOf = (text: string) => {
	return Array.from({ length: embeddingDimensions }, (_, index) =>
		index === text.length ? 1 : 0,
	);
};

const embeds: Embed = async (text) => ({ ok: true, value: embeddingOf(text) });

const translations: Record<string, string> = {
	"Pela saúde da minha mãe": "For the health of my dear mother",
	"Pelo emprego do meu irmão": "For my brother's job",
};

const translates: Translate = async (text) => {
	const translation = translations[text];
	if (!translation) throw new Error(`no translation for ${text}`);
	return { ok: true, value: translation };
};

const translationUnavailable: Translate = async () => {
	return { ok: false, error: { kind: "translation_unavailable" } };
};

const publish = async (text: string, language: Language = "en") => {
	const app = createTestApp({
		moderate: async () => ({
			ok: true,
			value: { publishable: true, language },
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

const publishedIntention = async () => {
	const [published] = await testDatabase().execute<{
		id: string;
		published_at: string;
	}>(sql`select id, published_at from intentions.intentions`);
	if (!published) throw new Error("the Intention was not published");
	return {
		intentionId: published.id,
		publishedAt: new Date(published.published_at),
	};
};

test("a published en Intention enters the Catalog with its language, embedding and publishedAt, and no Translation", async () => {
	await publish("For my brother's new job", "en");

	await quietly(createTestSweep({ embed: embeds }));

	expect(await testDatabase().select().from(catalog)).toEqual([
		{
			...(await publishedIntention()),
			text: "For my brother's new job",
			language: "en",
			original: true,
			embedding: embeddingOf("For my brother's new job"),
		},
	]);
});

test("a published pt Intention also enters the Catalog as an en Translation with its own embedding", async () => {
	await publish("Pela saúde da minha mãe", "pt");

	await quietly(createTestSweep({ embed: embeds, translate: translates }));

	const published = await publishedIntention();
	expect(
		await testDatabase().select().from(catalog).orderBy(catalog.language),
	).toEqual([
		{
			...published,
			text: "For the health of my dear mother",
			language: "en",
			original: false,
			embedding: embeddingOf("For the health of my dear mother"),
		},
		{
			...published,
			text: "Pela saúde da minha mãe",
			language: "pt",
			original: true,
			embedding: embeddingOf("Pela saúde da minha mãe"),
		},
	]);
});

test("a failed Translation still stores the original and is stored on a later tick", async () => {
	await publish("Pela saúde da minha mãe", "pt");

	await quietly(
		createTestSweep({ embed: embeds, translate: translationUnavailable }),
	);
	expect(
		(await testDatabase().select().from(catalog)).map((entry) => entry.text),
	).toEqual(["Pela saúde da minha mãe"]);

	await quietly(createTestSweep({ embed: embeds, translate: translates }));
	expect(
		(await testDatabase().select().from(catalog).orderBy(catalog.language)).map(
			(entry) => entry.text,
		),
	).toEqual(["For the health of my dear mother", "Pela saúde da minha mãe"]);
});

const catalogIntentionIds = async () => {
	return (await testDatabase().select().from(catalog)).map(
		(entry) => entry.intentionId,
	);
};

const archive = async (intentionId: string) => {
	await testDatabase().execute(
		sql`insert into intentions.outbox (type, payload, occurred_at)
			values ('IntentionArchived', ${JSON.stringify({ intentionId })}::jsonb, now() + interval '90 days')`,
	);
};

test("an archived pt Intention leaves the Catalog with its Translation", async () => {
	await publish("Pela saúde da minha mãe", "pt");
	await quietly(createTestSweep({ embed: embeds, translate: translates }));
	const { intentionId } = await publishedIntention();

	await archive(intentionId);
	await quietly(createTestSweep());

	expect(await catalogIntentionIds()).toEqual([]);
});

test("an archived Intention leaves the Catalog", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	const [intentionId] = await catalogIntentionIds();
	if (!intentionId) throw new Error("the Intention did not enter the Catalog");

	await archive(intentionId);
	await quietly(createTestSweep());

	expect(await catalogIntentionIds()).toEqual([]);
});

test("an event dispatched again leaves its Catalog entry unchanged, publishedAt included", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	const before = await testDatabase().select().from(catalog);

	await testDatabase().execute(
		sql`update intentions.outbox set processed_at = null`,
	);
	await quietly(createTestSweep({ embed: embeds }));

	expect(await testDatabase().select().from(catalog)).toEqual(before);
});

test("a processed event is not dispatched on the next tick", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));

	await quietly(createTestSweep());

	expect(await testDatabase().select().from(catalog)).toHaveLength(1);
});

const embeddingUnavailable: Embed = async () => {
	return {
		ok: false,
		error: { kind: "embedding_unavailable" },
	};
};

test("a failed embedding is retried on the next tick", async () => {
	await publish("For my brother's new job");

	await quietly(createTestSweep({ embed: embeddingUnavailable }));
	expect(await testDatabase().select().from(catalog)).toEqual([]);

	await quietly(createTestSweep({ embed: embeds }));
	expect(await testDatabase().select().from(catalog)).toHaveLength(1);
});

test("an archival waits for its Intention's failed embedding instead of overtaking it", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeddingUnavailable }));
	const [event] = await testDatabase().execute<{ id: string }>(
		sql`select payload->>'intentionId' as id from intentions.outbox`,
	);
	if (!event) throw new Error("the Intention has no outbox row");
	await archive(event.id);

	await quietly(createTestSweep({ embed: embeddingUnavailable }));
	await quietly(createTestSweep({ embed: embeds }));

	expect(await catalogIntentionIds()).toEqual([]);
});

test("one Intention's failed embedding does not hold back the others", async () => {
	await publish("For my brother's new job");
	await publish("For my sister's exams");
	const embedsAllButTheBrother: Embed = async (text, analytics) => {
		return text.includes("brother")
			? embeddingUnavailable(text, analytics)
			: embeds(text, analytics);
	};

	await quietly(createTestSweep({ embed: embedsAllButTheBrother }));

	expect(
		(await testDatabase().select().from(catalog)).map((entry) => entry.text),
	).toEqual(["For my sister's exams"]);
});

test("each tick logs how many Intentions it archived, how many events it dispatched and how many are left", async () => {
	await publish("For my brother's new job");
	await publish("For my sister's exams");
	const info = spyOn(console, "info").mockImplementation(() => {});

	try {
		await createTestSweep({ embed: embeddingUnavailable })();

		expect(info).toHaveBeenCalledWith(
			"sweeper tick: 0 Intentions archived, 0 events dispatched, 2 left for the next tick, 0 Suggestions, 0 Commitments and 0 rate limit windows removed",
		);
	} finally {
		info.mockRestore();
	}
});

test("the sweeper handler fails when any event is left pending", async () => {
	await publish("For my brother's new job");
	await publish("For my sister's exams");
	const embedsAllButTheBrother: Embed = async (text, analytics) => {
		return text.includes("brother")
			? embeddingUnavailable(text, analytics)
			: embeds(text, analytics);
	};

	await expect(
		quietly(createTestSweeperHandler({ embed: embedsAllButTheBrother })),
	).rejects.toThrow("1 event left pending");

	expect(
		(await testDatabase().select().from(catalog)).map((entry) => entry.text),
	).toEqual(["For my sister's exams"]);
});

test("the sweeper handler succeeds when no event is left pending", async () => {
	await publish("For my brother's new job");

	await quietly(createTestSweeperHandler({ embed: embeds }));
	await quietly(createTestSweeperHandler());

	expect(await testDatabase().select().from(catalog)).toHaveLength(1);
});

test("two sweeps running at once project each Intention and Language once", async () => {
	await publish("Pela saúde da minha mãe", "pt");
	const embedded: string[] = [];
	const embeddedByTheSecond: string[] = [];
	let second: Promise<unknown> | undefined;
	const embedsWhileASecondSweepRuns: Embed = async (text, analytics) => {
		embedded.push(text);
		second ??= createTestSweeperHandler({
			embed: async (secondText, secondAnalytics) => {
				embeddedByTheSecond.push(secondText);
				return embeds(secondText, secondAnalytics);
			},
			translate: translates,
		})();
		await second;
		return embeds(text, analytics);
	};

	await quietly(
		createTestSweeperHandler({
			embed: embedsWhileASecondSweepRuns,
			translate: translates,
		}),
	);

	expect(embedded).toEqual([
		"Pela saúde da minha mãe",
		"For the health of my dear mother",
	]);
	expect(embeddedByTheSecond).toEqual([]);
	expect(
		(await testDatabase().select().from(catalog).orderBy(catalog.language)).map(
			({ language, text }) => ({ language, text }),
		),
	).toEqual([
		{ language: "en", text: "For the health of my dear mother" },
		{ language: "pt", text: "Pela saúde da minha mãe" },
	]);
});

const publishedDaysAgo = async (days: number) => {
	await testDatabase().execute(
		sql`update intentions.intentions set published_at = now() - make_interval(days => ${days})`,
	);
};

const intentionStatuses = async () => {
	return (
		await testDatabase().execute<{ text: string; status: string }>(
			sql`select text, status from intentions.intentions order by text`,
		)
	).map(({ text, status }) => ({ text, status }));
};

const archivedEvents = async () => {
	return [
		...(await testDatabase().execute<{
			intention_id: string;
			processed: boolean;
		}>(
			sql`select payload->>'intentionId' as intention_id, processed_at is not null as processed
				from intentions.outbox where type = 'IntentionArchived'`,
		)),
	];
};

test("a sweep archives an Intention published more than 180 days ago, with one IntentionArchived event, and it leaves the Catalog", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	await publishedDaysAgo(181);

	await quietly(createTestSweep());

	const { intentionId } = await publishedIntention();
	expect(await intentionStatuses()).toEqual([
		{ text: "For my brother's new job", status: "archived" },
	]);
	expect(await archivedEvents()).toEqual([
		{ intention_id: intentionId, processed: true },
	]);
	expect(await catalogIntentionIds()).toEqual([]);
});

test("a sweep leaves an Intention published 179 days ago published and in the Catalog", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	await publishedDaysAgo(179);

	await quietly(createTestSweep());

	expect(await intentionStatuses()).toEqual([
		{ text: "For my brother's new job", status: "published" },
	]);
	expect(await archivedEvents()).toEqual([]);
	expect(await catalogIntentionIds()).toHaveLength(1);
});

test("an archived Intention keeps its text and its follow-up still shows it with its count", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	const { intentionId } = await publishedIntention();
	await recordCommitments(testDatabase(), {
		visitorId: crypto.randomUUID(),
		intentionIds: [intentionId],
	});
	await publishedDaysAgo(181);
	await quietly(createTestSweep());
	const [{ code } = { code: "" }] = await testDatabase().execute<{
		code: string;
	}>(sql`select code from intentions.intentions`);

	const response = await createTestApp().request(`/api/intentions/${code}`);

	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({
		status: "archived",
		text: "For my brother's new job",
		commitments: 1,
	});
});

test("a tick that archives one Intention logs it in the singular", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	await publishedDaysAgo(181);
	const info = spyOn(console, "info").mockImplementation(() => {});

	try {
		await createTestSweep()();

		expect(info).toHaveBeenCalledWith(
			"sweeper tick: 1 Intention archived, 1 events dispatched, 0 left for the next tick, 0 Suggestions, 0 Commitments and 0 rate limit windows removed",
		);
	} finally {
		info.mockRestore();
	}
});

test("sweeping again archives each Intention once, with one event", async () => {
	await publish("For my brother's new job");
	await publish("For my sister's exams");
	await quietly(createTestSweep({ embed: embeds }));
	await publishedDaysAgo(181);

	await quietly(createTestSweep());
	await quietly(createTestSweep());

	expect(await archivedEvents()).toHaveLength(2);
});

test("a sweep archives a backlog of more than 32,767 Intentions, with one event each", async () => {
	await testDatabase().execute(
		sql`insert into intentions.intentions (code, text, language, status, published_at)
			select 'backlog-' || n, 'For backlog ' || n, 'en', 'published', now() - make_interval(days => 181)
			from generate_series(1, 33000) as n`,
	);

	const archived = await createArchiveAgedOut(testDatabase())();

	const [counts] = await testDatabase().execute<{
		archived: number;
		events: number;
	}>(
		sql`select
			(select count(*)::int from intentions.intentions where status = 'archived') as archived,
			(select count(*)::int from intentions.outbox where type = 'IntentionArchived') as events`,
	);
	expect(archived).toBe(33000);
	expect(counts).toEqual({ archived: 33000, events: 33000 });
}, 30000);

test("two sweeps running at once archive each Intention once, with one event", async () => {
	await publish("For my brother's new job");
	await quietly(createTestSweep({ embed: embeds }));
	await publishedDaysAgo(181);
	const overlapping = createTestSweeperHandler();

	await quietly(() => Promise.all([overlapping(), overlapping()]));

	expect(await intentionStatuses()).toEqual([
		{ text: "For my brother's new job", status: "archived" },
	]);
	expect(await archivedEvents()).toHaveLength(1);
});
