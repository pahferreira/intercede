import { randomUUID } from "node:crypto";
import { createSubmitIntention } from "../../src/intentions";
import { createDatabase, type Database } from "../../src/platform/database";
import { createSubmissionLimit } from "../../src/platform/rate-limit";
import type { RequestSweep } from "../../src/platform/sweeper-port";
import { createTestApp } from "../app";
import {
	dropTestDatabase,
	prepareTestDatabase,
	testDatabaseUrl,
} from "../database";
import { createTestSweeperHandler } from "../sweep";
import { seededIntentions, turnstileTokenPrefix } from "./contract";
import {
	embedByWords,
	localAnalytics,
	moderateByPhrase,
	scriptedAgent,
	translateToSameText,
	verifyFakeTurnstile,
} from "./fakes";

const openAnalytics = () => localAnalytics;

const leaveForTheSeedSweep: RequestSweep = async () => {
	return { ok: true, value: undefined };
};

const publishSeeds = async (database: Database) => {
	const submitIntention = createSubmitIntention({
		database,
		moderate: moderateByPhrase,
		verifyTurnstile: verifyFakeTurnstile,
		consumeSubmissionLimit: createSubmissionLimit(database, {}),
		requestSweep: leaveForTheSeedSweep,
	});
	for (const text of Object.values(seededIntentions)) {
		const published = await submitIntention(
			{
				text,
				turnstileToken: `${turnstileTokenPrefix}seed`,
				visitorId: randomUUID(),
			},
			localAnalytics,
		);
		if (!published.ok) {
			throw new Error(`"${text}" was not published: ${published.error.kind}`);
		}
	}
};

const databaseUrl = testDatabaseUrl(
	process.env,
	`intercede_e2e_${randomUUID().replaceAll("-", "")}`,
);

const start = async () => {
	await prepareTestDatabase(databaseUrl);
	const database = createDatabase(databaseUrl);
	const sweep = createTestSweeperHandler({
		database,
		embed: embedByWords,
		translate: translateToSameText,
		openAnalytics,
	});
	const sweepBeforeResponding: RequestSweep = async () => {
		await sweep();
		return { ok: true, value: undefined };
	};
	await publishSeeds(database);
	await sweep();
	return Bun.serve({
		port: 0,
		fetch: createTestApp({
			database,
			openAnalytics,
			moderate: moderateByPhrase,
			requestSweep: sweepBeforeResponding,
			embed: embedByWords,
			agent: scriptedAgent,
			verifyTurnstile: verifyFakeTurnstile,
		}).fetch,
	});
};

const starting = start();

const stop = async (exitCode: number) => {
	const server = await starting.catch(() => undefined);
	await server?.stop();
	await dropTestDatabase(databaseUrl);
	process.exit(exitCode);
};

process.once("SIGTERM", () => stop(0));
process.once("SIGINT", () => stop(0));

try {
	console.log(`API listening on ${(await starting).url}`);
} catch (error) {
	console.error(error);
	await stop(1);
}
