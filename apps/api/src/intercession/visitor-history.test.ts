import { expect, spyOn, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import { createTestSweep } from "../../test/sweep";
import { archivedAfterDays } from "../intentions";
import { visitorHistoryKeptDays } from "./domain/visitor-history";

const firstVisitor = "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37";
const secondVisitor = "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24";
const justPast = "180 days 1 minute";
const justInside = "179 days 23 hours 59 minutes";

const archivedIntention = async (code: string) => {
	const [intention] = await testDatabase().execute<{ id: string }>(
		sql`insert into intentions.intentions (code, text, language, status, published_at) values (${code}, 'For my brother''s new job', 'en', 'archived', now() - interval '200 days') returning id`,
	);
	if (!intention) throw new Error("the Intention was not inserted");
	return intention.id;
};

const suggestedAgo = async (
	intentionId: string,
	visitorId: string,
	age: string,
) => {
	await testDatabase().execute(
		sql`insert into intercession.suggestions (visitor_id, intention_id, suggested_at) values (${visitorId}, ${intentionId}, now() - ${age}::interval)`,
	);
};

const committedAgo = async (
	intentionId: string,
	visitorId: string,
	age: string,
) => {
	await testDatabase().execute(
		sql`insert into intercession.commitments (visitor_id, intention_id, committed_on, committed_at) values (${visitorId}, ${intentionId}, ((now() - ${age}::interval) at time zone 'utc')::date, now() - ${age}::interval)`,
	);
};

const counted = async (intentionId: string, intercessors: number) => {
	await testDatabase().execute(
		sql`insert into intercession.commitment_counts (intention_id, intercessors) values (${intentionId}, ${intercessors})`,
	);
};

const keptSuggestions = async () => {
	return [
		...(await testDatabase().execute<{ visitor_id: string }>(
			sql`select visitor_id from intercession.suggestions order by visitor_id`,
		)),
	].map((row) => row.visitor_id);
};

const keptCommitments = async () => {
	return [
		...(await testDatabase().execute<{ visitor_id: string }>(
			sql`select visitor_id from intercession.commitments order by visitor_id`,
		)),
	].map((row) => row.visitor_id);
};

const storedCounts = async () => {
	return [
		...(await testDatabase().execute<{
			intention_id: string;
			intercessors: number;
		}>(
			sql`select intention_id, intercessors from intercession.commitment_counts order by intention_id`,
		)),
	];
};

const prayerCount = async (code: string) => {
	const response = await createTestApp().request(`/api/intentions/${code}`);
	const { commitments } = (await response.json()) as { commitments: number };
	return commitments;
};

test("a sweep removes Suggestions older than 180 days and keeps younger ones", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	await suggestedAgo(brotherJob, firstVisitor, justPast);
	await suggestedAgo(brotherJob, secondVisitor, justInside);

	await createTestSweep()();

	expect(await keptSuggestions()).toEqual([secondVisitor]);
});

test("a sweep removes Commitments older than 180 days and keeps younger ones", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	await committedAgo(brotherJob, firstVisitor, justPast);
	await committedAgo(brotherJob, secondVisitor, justInside);

	await createTestSweep()();

	expect(await keptCommitments()).toEqual([secondVisitor]);
});

test("removing Commitments never lowers a prayer count, even one the stored count missed", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	const uncounted = await archivedIntention("INT-9P4WT");
	await counted(brotherJob, 1);
	await committedAgo(brotherJob, firstVisitor, justPast);
	await committedAgo(brotherJob, secondVisitor, justPast);
	await committedAgo(uncounted, firstVisitor, justPast);
	const before = [
		await prayerCount("INT-7K3QD"),
		await prayerCount("INT-9P4WT"),
	];

	await createTestSweep()();

	expect(await keptCommitments()).toEqual([]);
	expect([
		await prayerCount("INT-7K3QD"),
		await prayerCount("INT-9P4WT"),
	]).toEqual(before);
	expect(before).toEqual([2, 1]);
});

test("a sweep never removes a stored prayer count", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	const forgotten = await archivedIntention("INT-9P4WT");
	await counted(brotherJob, 2);
	await counted(forgotten, 4);
	await committedAgo(brotherJob, firstVisitor, justPast);

	await createTestSweep()();

	expect(await storedCounts()).toEqual(
		[
			{ intention_id: brotherJob, intercessors: 2 },
			{ intention_id: forgotten, intercessors: 4 },
		].sort((a, b) => a.intention_id.localeCompare(b.intention_id)),
	);
});

test("a repeated sweep leaves the kept history and prayer counts as they were", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	await suggestedAgo(brotherJob, firstVisitor, justPast);
	await suggestedAgo(brotherJob, secondVisitor, justInside);
	await committedAgo(brotherJob, firstVisitor, justPast);
	await committedAgo(brotherJob, secondVisitor, justInside);
	const sweep = createTestSweep();
	await sweep();
	const afterFirst = {
		suggestions: await keptSuggestions(),
		commitments: await keptCommitments(),
		counts: await storedCounts(),
		prayerCount: await prayerCount("INT-7K3QD"),
	};

	await sweep();

	expect({
		suggestions: await keptSuggestions(),
		commitments: await keptCommitments(),
		counts: await storedCounts(),
		prayerCount: await prayerCount("INT-7K3QD"),
	}).toEqual(afterFirst);
	expect(afterFirst.prayerCount).toBe(2);
});

const storedRowVersion = async (intentionId: string) => {
	const [row] = await testDatabase().execute<{ ctid: string }>(
		sql`select ctid::text from intercession.commitment_counts where intention_id = ${intentionId}`,
	);
	return row?.ctid;
};

test("a sweep leaves alone a stored prayer count that is not short", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	await counted(brotherJob, 3);
	await committedAgo(brotherJob, firstVisitor, justInside);
	await committedAgo(brotherJob, secondVisitor, justInside);
	const before = await storedRowVersion(brotherJob);

	await createTestSweep()();

	expect(await storedRowVersion(brotherJob)).toBe(before);
	expect(await prayerCount("INT-7K3QD")).toBe(3);
});

test("a sweep logs how many Suggestions, Commitments and rate limit windows it removed", async () => {
	const brotherJob = await archivedIntention("INT-7K3QD");
	await suggestedAgo(brotherJob, firstVisitor, justPast);
	await suggestedAgo(brotherJob, secondVisitor, justPast);
	await committedAgo(brotherJob, firstVisitor, justPast);
	await testDatabase().execute(
		sql`insert into platform.rate_limit_counters (action, subject, window_start, count) values ('submission', ${firstVisitor}, now() - interval '3 days', 1)`,
	);
	const info = spyOn(console, "info").mockImplementation(() => {});

	try {
		await createTestSweep()();

		expect(info).toHaveBeenCalledWith(
			"sweeper tick: 0 Intentions archived, 0 events dispatched, 0 left for the next tick, 2 Suggestions, 1 Commitments and 1 rate limit windows removed",
		);
	} finally {
		info.mockRestore();
	}
});

test("visitor history is kept at least as long as an Intention stays committable", () => {
	expect(visitorHistoryKeptDays).toBeGreaterThanOrEqual(archivedAfterDays);
});
