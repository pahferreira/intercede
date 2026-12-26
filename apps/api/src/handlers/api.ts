import { streamHandle } from "hono/aws-lambda";
import { createApp } from "../app";
import {
	createFindFollowUp,
	createNovaModerator,
	createSubmitIntention,
} from "../intentions";
import {
	createCommit,
	createCountCommitments,
	createNovaSearchAgent,
	createSearch,
	createSuggestMostNeeded,
	createTitanEmbedder,
} from "../intercession";
import {
	createPostHogAnalytics,
	requirePostHogSettings,
} from "../platform/analytics";
import {
	createDatabase,
	createDatabaseProbe,
	requireDatabaseUrl,
} from "../platform/database";
import {
	createMostNeededLimit,
	createSearchTurnLimit,
	createSubmissionLimit,
} from "../platform/rate-limit";
import { createHmacSigner, requireTranscriptKey } from "../platform/signature";
import {
	createLambdaSweepRequest,
	requireSweeperFunctionName,
} from "../platform/sweeper";
import { createSearchTokenBudget } from "../platform/token-budget";
import {
	createTurnstileVerifier,
	requireTurnstileSecret,
} from "../platform/turnstile";

const database = createDatabase(requireDatabaseUrl());
const isDatabaseReachable = createDatabaseProbe(database);
const openAnalytics = createPostHogAnalytics(requirePostHogSettings());
const verifyTurnstile = createTurnstileVerifier({
	secret: requireTurnstileSecret(),
});
const requestSweep = createLambdaSweepRequest({
	functionName: requireSweeperFunctionName(),
});
const transcriptSigner = createHmacSigner(requireTranscriptKey());

export const handler = streamHandle(
	createApp({
		isDatabaseReachable,
		openAnalytics,
		submitIntention: createSubmitIntention({
			database,
			moderate: createNovaModerator(),
			verifyTurnstile,
			consumeSubmissionLimit: createSubmissionLimit(database),
			requestSweep,
		}),
		findFollowUp: createFindFollowUp({
			database,
			countCommitments: createCountCommitments({ database }),
		}),
		search: createSearch({
			database,
			embed: createTitanEmbedder(),
			agent: createNovaSearchAgent(),
			transcriptSigner,
			verifyTurnstile,
			consumeSearchTurn: createSearchTurnLimit(database),
			tokenBudget: createSearchTokenBudget(database),
		}),
		commit: createCommit({ database }),
		suggestMostNeeded: createSuggestMostNeeded({
			database,
			consumeMostNeeded: createMostNeededLimit(database),
		}),
	}),
);
