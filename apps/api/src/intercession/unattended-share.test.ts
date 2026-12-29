import { expect, test } from "bun:test";
import { testDatabase } from "../../test/database";
import { putInCatalog } from "./adapters/persistence/catalog-store";
import { recordCommitments } from "./adapters/persistence/commitment-store";
import { embeddingDimensions } from "./application/embed";
import { createMeasureUnattendedShare } from "./application/measure-unattended-share";

const now = new Date("2026-12-18T12:00:00Z");

const daysBefore = (days: number) => {
	return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
};

const embedding = Array.from({ length: embeddingDimensions }, () => 0.1);

const published = async (publishedAt: Date) => {
	const intentionId = crypto.randomUUID();
	await putInCatalog(testDatabase(), {
		intentionId,
		text: "For my brother's new job",
		language: "en",
		original: true,
		embedding,
		publishedAt,
	});
	return intentionId;
};

const publishedWithTranslation = async (publishedAt: Date) => {
	const intentionId = crypto.randomUUID();
	await putInCatalog(testDatabase(), {
		intentionId,
		text: "Pelo emprego do meu irmão",
		language: "pt",
		original: true,
		embedding,
		publishedAt,
	});
	await putInCatalog(testDatabase(), {
		intentionId,
		text: "For my brother's job",
		language: "en",
		original: false,
		embedding,
		publishedAt,
	});
};

const measure = () => {
	return createMeasureUnattendedShare({ database: testDatabase() })(now);
};

test("the Unattended share is the part of the Intentions published more than 7 days ago that have no Commitments", async () => {
	await published(daysBefore(8));
	await published(daysBefore(20));
	await published(daysBefore(10));
	await published(daysBefore(2));
	const committed = await published(daysBefore(30));
	await recordCommitments(testDatabase(), {
		visitorId: crypto.randomUUID(),
		intentionIds: [committed],
	});

	expect(await measure()).toEqual({
		publishedMoreThan7DaysAgo: 4,
		unattended: 3,
		share: 0.75,
	});
});

test("a Translation does not count as another Intention in the Unattended share", async () => {
	await publishedWithTranslation(daysBefore(8));
	const committed = await published(daysBefore(30));
	await recordCommitments(testDatabase(), {
		visitorId: crypto.randomUUID(),
		intentionIds: [committed],
	});

	expect(await measure()).toEqual({
		publishedMoreThan7DaysAgo: 2,
		unattended: 1,
		share: 0.5,
	});
});

test("with no Intention published more than 7 days ago, the Unattended share is 0", async () => {
	await published(daysBefore(2));

	expect(await measure()).toEqual({
		publishedMoreThan7DaysAgo: 0,
		unattended: 0,
		share: 0,
	});
});

test("Intentions published more than 180 days ago are left out of the Unattended share", async () => {
	await published(daysBefore(181));
	await published(daysBefore(179));

	expect(await measure()).toEqual({
		publishedMoreThan7DaysAgo: 1,
		unattended: 1,
		share: 1,
	});
});
