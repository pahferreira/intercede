import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { testDatabase } from "../../test/database";
import { createTestSweep } from "../../test/sweep";
import {
	createRateLimit,
	mostNeededPerHour,
	searchTurnsPerHour,
	submissionsPerDay,
} from "./rate-limit";

const visitor = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a6e";

const at = (iso: string) => {
	const clock = { now: new Date(iso) };
	return { clock, now: () => clock.now };
};

test("the limit allows that many attempts a day, then refuses", async () => {
	const { now } = at("2026-11-18T09:00:00Z");
	const consume = createRateLimit(testDatabase(), {
		action: "submission",
		per: "day",
		limit: 2,
		now,
	});

	expect(await consume(visitor)).toBe(true);
	expect(await consume(visitor)).toBe(true);
	expect(await consume(visitor)).toBe(false);
});

test("the limit starts again on the next UTC day", async () => {
	const { clock, now } = at("2026-11-18T23:59:00Z");
	const consume = createRateLimit(testDatabase(), {
		action: "submission",
		per: "day",
		limit: 1,
		now,
	});
	await consume(visitor);
	expect(await consume(visitor)).toBe(false);

	clock.now = new Date("2026-11-19T00:01:00Z");

	expect(await consume(visitor)).toBe(true);
});

test("an hourly limit starts again on the next UTC hour", async () => {
	const { clock, now } = at("2026-11-18T09:10:00Z");
	const consume = createRateLimit(testDatabase(), {
		action: "search_turn",
		per: "hour",
		limit: 1,
		now,
	});
	await consume(visitor);
	clock.now = new Date("2026-11-18T09:59:00Z");
	expect(await consume(visitor)).toBe(false);

	clock.now = new Date("2026-11-18T10:00:00Z");

	expect(await consume(visitor)).toBe(true);
});

test("search turns default to 20 per Visitor an hour", () => {
	expect(searchTurnsPerHour({})).toBe(20);
});

test("SEARCH_TURNS_PER_VISITOR_PER_HOUR sets the search turn limit", () => {
	expect(searchTurnsPerHour({ SEARCH_TURNS_PER_VISITOR_PER_HOUR: "40" })).toBe(
		40,
	);
});

test.each(["0", "1.5"])(
	"SEARCH_TURNS_PER_VISITOR_PER_HOUR=%s is refused",
	(value) => {
		expect(() =>
			searchTurnsPerHour({ SEARCH_TURNS_PER_VISITOR_PER_HOUR: value }),
		).toThrow("SEARCH_TURNS_PER_VISITOR_PER_HOUR");
	},
);

test("Most Needed requests default to 20 per Visitor an hour", () => {
	expect(mostNeededPerHour({})).toBe(20);
});

test("MOST_NEEDED_PER_VISITOR_PER_HOUR sets the Most Needed limit", () => {
	expect(mostNeededPerHour({ MOST_NEEDED_PER_VISITOR_PER_HOUR: "40" })).toBe(
		40,
	);
});

test("submissions default to 3 per Visitor a day", () => {
	expect(submissionsPerDay({})).toBe(3);
});

test("SUBMISSIONS_PER_VISITOR_PER_DAY sets the submission limit", () => {
	expect(submissionsPerDay({ SUBMISSIONS_PER_VISITOR_PER_DAY: "5" })).toBe(5);
});

test.each(["0", "-1", "2.5", "three"])(
	"SUBMISSIONS_PER_VISITOR_PER_DAY=%s is refused",
	(value) => {
		expect(() =>
			submissionsPerDay({ SUBMISSIONS_PER_VISITOR_PER_DAY: value }),
		).toThrow("SUBMISSIONS_PER_VISITOR_PER_DAY");
	},
);

const windowStartedAgo = async (subject: string, age: string) => {
	await testDatabase().execute(
		sql`insert into platform.rate_limit_counters (action, subject, window_start, count) values ('submission', ${subject}, now() - ${age}::interval, 1)`,
	);
};

const keptWindows = async () => {
	return [
		...(await testDatabase().execute<{ subject: string }>(
			sql`select subject from platform.rate_limit_counters order by subject`,
		)),
	].map((row) => row.subject);
};

test("a sweep removes rate limit windows that started more than 2 days ago and keeps the rest", async () => {
	await windowStartedAgo("expired", "2 days 1 minute");
	await windowStartedAgo("kept", "1 day 23 hours 59 minutes");

	await createTestSweep()();

	expect(await keptWindows()).toEqual(["kept"]);
});

test("a sweep leaves the current window's limit in force", async () => {
	const consume = createRateLimit(testDatabase(), {
		action: "submission",
		per: "day",
		limit: 1,
	});
	await consume(visitor);

	await createTestSweep()();

	expect(await consume(visitor)).toBe(false);
});
