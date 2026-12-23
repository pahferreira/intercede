import { randomUUID } from "node:crypto";
import { createSubmitIntention } from "../../src/intentions";
import { createDatabase, type Database } from "../../src/platform/database";
import { createSubmissionLimit } from "../../src/platform/rate-limit";
import { createTestApp } from "../app";
import {
	dropTestDatabase,
	prepareTestDatabase,
	testDatabaseUrl,
} from "../database";
import { createTestSweep } from "../sweep";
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

const createSubmission = (database: Database) => {
	return createSubmitIntention({
		database,
		moderate: moderateByPhrase,
		verifyTurnstile: verifyFakeTurnstile,
		consumeSubmissionLimit: createSubmissionLimit(database, {}),
	});
};

const seedCatalog = async (database: Database) => {
	const submitIntention = createSubmission(database);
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
	await createTestSweep({
		database,
		embed: embedByWords,
		translate: translateToSameText,
		openAnalytics,
	})();
};

const databaseUrl = testDatabaseUrl(
	process.env,
	`intercede_e2e_${randomUUID().replaceAll("-", "")}`,
);

const stop = async (exitCode: number) => {
	await dropTestDatabase(databaseUrl);
	process.exit(exitCode);
};

process.once("SIGTERM", () => stop(0));
process.once("SIGINT", () => stop(0));

try {
	await prepareTestDatabase(databaseUrl);
	const database = createDatabase(databaseUrl);
	await seedCatalog(database);
	const server = Bun.serve({
		port: 0,
		fetch: createTestApp({
			database,
			openAnalytics,
			submitIntention: createSubmission(database),
			embed: embedByWords,
			agent: scriptedAgent,
			verifyTurnstile: verifyFakeTurnstile,
		}).fetch,
	});
	console.log(`API listening on ${server.url}`);
} catch (error) {
	console.error(error);
	await stop(1);
}
