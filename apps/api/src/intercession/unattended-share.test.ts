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

const published = async (intentionId: string, publishedAt: Date) => {
	await putInCatalog(testDatabase(), {
		intentionId,
		text: "For my brother's new job",
		language: "en",
		embedding: Array.from({ length: embeddingDimensions }, () => 0.1),
		publishedAt,
	});
};

const ids = Array.from(
	{ length: 5 },
	(_, index) => `0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a8${index}`,
);

test("the Unattended share is the part of the Intentions published more than 7 days ago that have no Commitments", async () => {
	const [first, second, third, fourth, recent] = ids as [
		string,
		string,
		string,
		string,
		string,
	];
	await published(first, daysBefore(8));
	await published(second, daysBefore(20));
	await published(third, daysBefore(30));
	await published(fourth, daysBefore(10));
	await published(recent, daysBefore(2));
	await recordCommitments(testDatabase(), {
		visitorId: crypto.randomUUID(),
		intentionIds: [third],
	});

	expect(
		await createMeasureUnattendedShare({ database: testDatabase() })(now),
	).toEqual({ publishedOverAWeekAgo: 4, unattended: 3, share: 0.75 });
});

test("with no Intention published more than 7 days ago, the Unattended share is 0", async () => {
	await published(ids[0] ?? "", daysBefore(2));

	expect(
		await createMeasureUnattendedShare({ database: testDatabase() })(now),
	).toEqual({ publishedOverAWeekAgo: 0, unattended: 0, share: 0 });
});
