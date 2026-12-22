import { createApp } from "./app";
import {
	createFindFollowUp,
	createNovaModerator,
	createSubmitIntention,
} from "./intentions";
import {
	createCommit,
	createCountCommitments,
	createNovaSearchAgent,
	createSearch,
	createSuggestMostNeeded,
	createTitanEmbedder,
} from "./intercession";
import { createPostHogAnalytics, postHogSettings } from "./platform/analytics";
import {
	createDatabase,
	createDatabaseProbe,
	localOrConfiguredDatabaseUrl,
} from "./platform/database";
import {
	createMostNeededLimit,
	createSearchTurnLimit,
	createSubmissionLimit,
} from "./platform/rate-limit";
import { createHmacSigner } from "./platform/signature";
import { createSearchTokenBudget } from "./platform/token-budget";
import { createTurnstileVerifier } from "./platform/turnstile";

const alwaysPassesTurnstileSecret = "1x0000000000000000000000000000000AA";
const localTranscriptKey = "local-transcript-signing-key";

const database = createDatabase(localOrConfiguredDatabaseUrl());
const isDatabaseReachable = createDatabaseProbe(database);
const openAnalytics = createPostHogAnalytics(postHogSettings());
const verifyTurnstile = createTurnstileVerifier({
	secret: process.env.TURNSTILE_SECRET_KEY ?? alwaysPassesTurnstileSecret,
});

const server = Bun.serve({
	port: Number(process.env.API_PORT ?? 3000),
	fetch: createApp({
		isDatabaseReachable,
		openAnalytics,
		submitIntention: createSubmitIntention({
			database,
			moderate: createNovaModerator(),
			verifyTurnstile,
			consumeSubmissionLimit: createSubmissionLimit(database),
		}),
		findFollowUp: createFindFollowUp({
			database,
			countCommitments: createCountCommitments({ database }),
		}),
		search: createSearch({
			database,
			embed: createTitanEmbedder(),
			agent: createNovaSearchAgent(),
			transcriptSigner: createHmacSigner(
				process.env.TRANSCRIPT_SIGNING_KEY ?? localTranscriptKey,
			),
			verifyTurnstile,
			consumeSearchTurn: createSearchTurnLimit(database),
			tokenBudget: createSearchTokenBudget(database),
		}),
		commit: createCommit({ database }),
		suggestMostNeeded: createSuggestMostNeeded({
			database,
			consumeMostNeeded: createMostNeededLimit(database),
		}),
	}).fetch,
});

console.log(`API listening on ${server.url}`);
