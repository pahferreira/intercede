import { expect, spyOn, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { testDatabase } from "../../test/database";
import { createTestSweep } from "../../test/sweep";
import type { Language } from "../intentions";
import { createPostHogAnalytics } from "../platform/analytics";
import { catalog } from "./adapters/persistence/schema";
import { createBackfillTranslations } from "./application/backfill-translations";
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

const translationNotExpected: Translate = async () => {
	throw new Error("this test does not expect a translation call");
};

const analytics = createPostHogAnalytics({
	key: undefined,
	host: "http://posthog.invalid",
})();

const publishedAt = new Date(Date.now() - 24 * 60 * 60 * 1000);

const inCatalog = async (
	text: string,
	language: Language,
	published = publishedAt,
) => {
	const intentionId = crypto.randomUUID();
	await testDatabase()
		.insert(catalog)
		.values({
			intentionId,
			text,
			language,
			original: true,
			embedding: embeddingOf(text),
			publishedAt: published,
		});
	return intentionId;
};

const quietly = async (run: () => Promise<unknown>) => {
	const info = spyOn(console, "info").mockImplementation(() => {});
	try {
		await run();
	} finally {
		info.mockRestore();
	}
};

const backfill = (overrides: { translate?: Translate } = {}) => {
	return createBackfillTranslations({
		database: testDatabase(),
		embed: embeds,
		translate: overrides.translate ?? translates,
	})(analytics);
};

test("a pt original without a Translation gets an en Translation with its own embedding and the original's publishedAt", async () => {
	const intentionId = await inCatalog("Pela saúde da minha mãe", "pt");

	expect(await backfill()).toEqual({ translated: 1, failed: 0 });

	expect(
		await testDatabase().select().from(catalog).orderBy(catalog.language),
	).toEqual([
		{
			intentionId,
			text: "For the health of my dear mother",
			language: "en",
			original: false,
			embedding: embeddingOf("For the health of my dear mother"),
			publishedAt,
		},
		{
			intentionId,
			text: "Pela saúde da minha mãe",
			language: "pt",
			original: true,
			embedding: embeddingOf("Pela saúde da minha mãe"),
			publishedAt,
		},
	]);
});

test("running it again changes nothing", async () => {
	await inCatalog("Pela saúde da minha mãe", "pt");
	await backfill();
	const before = await testDatabase().select().from(catalog);

	expect(await backfill({ translate: translationNotExpected })).toEqual({
		translated: 0,
		failed: 0,
	});

	expect(await testDatabase().select().from(catalog)).toEqual(before);
});

test("an en original gets no Translation", async () => {
	await inCatalog("For my brother's new job", "en");

	expect(await backfill({ translate: translationNotExpected })).toEqual({
		translated: 0,
		failed: 0,
	});

	expect(await testDatabase().select().from(catalog)).toHaveLength(1);
});

test("a failure partway through is fixed by running it again, skipping what was already translated", async () => {
	await inCatalog("Pela saúde da minha mãe", "pt");
	await inCatalog("Pelo emprego do meu irmão", "pt");
	const translatesAllButTheBrother: Translate = async (text, analytics) => {
		return text.includes("irmão")
			? { ok: false, error: { kind: "translation_unavailable" } }
			: translates(text, analytics);
	};

	expect(await backfill({ translate: translatesAllButTheBrother })).toEqual({
		translated: 1,
		failed: 1,
	});
	const translatesOnlyTheBrother: Translate = async (text, analytics) => {
		if (!text.includes("irmão"))
			throw new Error(`${text} was translated again`);
		return translates(text, analytics);
	};
	expect(await backfill({ translate: translatesOnlyTheBrother })).toEqual({
		translated: 1,
		failed: 0,
	});

	expect(
		(
			await testDatabase()
				.select()
				.from(catalog)
				.where(eq(catalog.original, false))
				.orderBy(catalog.text)
		).map((entry) => entry.text),
	).toEqual(["For my brother's job", "For the health of my dear mother"]);
});

test("an Intention published more than 180 days ago is not translated, even before it is archived", async () => {
	await inCatalog(
		"Pela saúde da minha mãe",
		"pt",
		new Date(Date.now() - 181 * 24 * 60 * 60 * 1000),
	);

	expect(await backfill({ translate: translationNotExpected })).toEqual({
		translated: 0,
		failed: 0,
	});
});

test("an archived Intention is not translated", async () => {
	const intentionId = await inCatalog("Pela saúde da minha mãe", "pt");
	await testDatabase().execute(
		sql`insert into intentions.outbox (type, payload, occurred_at)
			values ('IntentionArchived', ${JSON.stringify({ intentionId })}::jsonb, now())`,
	);
	await quietly(createTestSweep());

	expect(await backfill({ translate: translationNotExpected })).toEqual({
		translated: 0,
		failed: 0,
	});

	expect(await testDatabase().select().from(catalog)).toEqual([]);
});

test("an Intention archived while it is being translated gets no Translation", async () => {
	const intentionId = await inCatalog("Pela saúde da minha mãe", "pt");
	const archivedWhileTranslating: Translate = async (text, analytics) => {
		await testDatabase()
			.delete(catalog)
			.where(eq(catalog.intentionId, intentionId));
		return translates(text, analytics);
	};

	expect(await backfill({ translate: archivedWhileTranslating })).toEqual({
		translated: 0,
		failed: 0,
	});

	expect(await testDatabase().select().from(catalog)).toEqual([]);
});
