import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import { createTestSweep } from "../../test/sweep";
import { intentions } from "./adapters/persistence/schema";
import type { IntentionStatus } from "./domain/intention";

const followUp = (code: string) => {
	return createTestApp().request(`/api/intentions/${code}`);
};

const stored = async (code: string, status: IntentionStatus = "published") => {
	const [intention] = await testDatabase()
		.insert(intentions)
		.values({
			code,
			text: "For my brother's new job",
			language: "en",
			status,
			publishedAt: new Date("2026-11-12T14:30:00.000Z"),
		})
		.returning();
	if (!intention) throw new Error("the Intention was not inserted");
	return intention.id;
};

const committed = async (
	intentionId: string,
	visitorId: string,
	committedOn = "2026-11-13",
) => {
	await testDatabase().execute(
		sql`insert into intercession.commitments (visitor_id, intention_id, committed_on) values (${visitorId}, ${intentionId}, ${committedOn})`,
	);
};

const counted = async (intentionId: string, intercessors: number) => {
	await testDatabase().execute(
		sql`insert into intercession.commitment_counts (intention_id, intercessors) values (${intentionId}, ${intercessors})`,
	);
};

const backfillCounts = async () => {
	const migration = await readFile(
		join(
			import.meta.dir,
			"../../drizzle/0009_intercession_commitment_counts.sql",
		),
		"utf8",
	);
	const backfill = migration
		.split("--> statement-breakpoint")
		.find((statement) => statement.trim().startsWith("INSERT"));
	if (!backfill) throw new Error("the migration has no backfill");
	await testDatabase().execute(sql.raw(backfill));
};

const commitmentsRemoved = async () => {
	await testDatabase().execute(sql`delete from intercession.commitments`);
};

const computedCounts = () => {
	return testDatabase().execute<{ intention_id: string; visitors: number }>(
		sql`select intention_id, count(distinct visitor_id)::int as visitors from intercession.commitments group by intention_id`,
	);
};

test("a published Intention's follow-up shows its text, publication date and Commitment count", async () => {
	await stored("INT-7K3QD");

	const response = await followUp("INT-7K3QD");

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		status: "published",
		text: "For my brother's new job",
		publishedAt: "2026-11-12T14:30:00.000Z",
		commitments: 0,
	});
});

test("the migration gives every Intention the count of distinct Visitors its Commitments show", async () => {
	const brotherJob = await stored("INT-7K3QD");
	const archived = await stored("INT-2M8XR", "archived");
	const uncommitted = await stored("INT-9P4WT");
	await committed(brotherJob, "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37");
	await committed(
		brotherJob,
		"5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37",
		"2026-11-14",
	);
	await committed(brotherJob, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");
	await committed(archived, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");
	const computed = new Map(
		[...(await computedCounts())].map((row) => [
			row.intention_id,
			row.visitors,
		]),
	);

	await backfillCounts();
	await commitmentsRemoved();

	for (const [code, id] of [
		["INT-7K3QD", brotherJob],
		["INT-2M8XR", archived],
		["INT-9P4WT", uncommitted],
	] as const) {
		const response = await followUp(code);
		expect(await response.json()).toMatchObject({
			commitments: computed.get(id) ?? 0,
		});
	}
	expect(computed.get(brotherJob)).toBe(2);
	expect(computed.get(archived)).toBe(1);
});

test("a sweep raises a prayer count that is short of the distinct Visitors its Commitments show", async () => {
	const brotherJob = await stored("INT-7K3QD");
	const uncounted = await stored("INT-9P4WT");
	await counted(brotherJob, 1);
	await committed(brotherJob, "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37");
	await committed(brotherJob, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");
	await committed(uncounted, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");

	await createTestSweep()();
	await commitmentsRemoved();

	expect(await (await followUp("INT-7K3QD")).json()).toMatchObject({
		commitments: 2,
	});
	expect(await (await followUp("INT-9P4WT")).json()).toMatchObject({
		commitments: 1,
	});
});

test("a sweep never lowers a prayer count whose Commitments are gone", async () => {
	const brotherJob = await stored("INT-7K3QD", "archived");
	await counted(brotherJob, 3);
	await committed(brotherJob, "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37");

	await createTestSweep()();

	expect(await (await followUp("INT-7K3QD")).json()).toMatchObject({
		commitments: 3,
	});
});

test("a Commitment recorded without raising the stored count still shows before the next sweep", async () => {
	const brotherJob = await stored("INT-7K3QD");
	const uncounted = await stored("INT-9P4WT");
	await counted(brotherJob, 1);
	await committed(brotherJob, "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37");
	await committed(brotherJob, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");
	await committed(uncounted, "9e1b7c3d-2a4f-4d6e-8b0c-1f3a5e7d9c24");

	expect(await (await followUp("INT-7K3QD")).json()).toMatchObject({
		commitments: 2,
	});
	expect(await (await followUp("INT-9P4WT")).json()).toMatchObject({
		commitments: 1,
	});
});

test("an Archived Intention's follow-up says so and still shows its count", async () => {
	const brotherJob = await stored("INT-7K3QD", "archived");
	await counted(brotherJob, 1);

	const response = await followUp("INT-7K3QD");

	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({
		status: "archived",
		commitments: 1,
	});
});

test.each(["INT-2M8XR", "not-a-code", "%27%3B%20drop%20table"])(
	"the unknown code %s is answered the same, whether missing or invalid",
	async (code) => {
		await stored("INT-7K3QD");

		const response = await followUp(code);

		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ status: "not_found" });
	},
);
