import { type AppDependencies, createApp } from "../src/app";
import {
	createFindFollowUp,
	createSubmitIntention,
	type Moderate,
} from "../src/intentions";
import {
	createCommit,
	createCountCommitments,
	createSearch,
	createSuggestMostNeeded,
	type Embed,
	type SearchAgent,
} from "../src/intercession";
import { createPostHogAnalytics } from "../src/platform/analytics";
import { createDatabaseProbe, type Database } from "../src/platform/database";
import {
	createMostNeededLimit,
	createSearchTurnLimit,
	createSubmissionLimit,
} from "../src/platform/rate-limit";
import type { ConsumeRateLimit } from "../src/platform/rate-limit-port";
import { createHmacSigner } from "../src/platform/signature";
import type { Signer } from "../src/platform/signature-port";
import type { RequestSweep } from "../src/platform/sweeper-port";
import { createSearchTokenBudget } from "../src/platform/token-budget";
import type { TokenBudget } from "../src/platform/token-budget-port";
import type { VerifyTurnstile } from "../src/platform/turnstile-port";
import { testDatabase } from "./database";

type TestAppOverrides = Partial<AppDependencies> & {
	database?: Database;
	moderate?: Moderate;
	verifyTurnstile?: VerifyTurnstile;
	requestSweep?: RequestSweep;
	embed?: Embed;
	agent?: SearchAgent;
	consumeSearchTurn?: ConsumeRateLimit;
	consumeMostNeeded?: ConsumeRateLimit;
	tokenBudget?: TokenBudget;
	transcriptSigner?: Signer;
};

const moderationNotExpected: Moderate = async () => {
	throw new Error("this test does not expect a moderation call");
};

const passesTurnstile: VerifyTurnstile = async () => true;

const acceptsSweep: RequestSweep = async () => ({ ok: true, value: undefined });

const embeddingNotExpected: Embed = async () => {
	throw new Error("this test does not expect an embedding call");
};

const agentNotExpected: SearchAgent = () => {
	throw new Error("this test does not expect a search agent call");
};

export const createTestApp = ({
	database = testDatabase(),
	moderate = moderationNotExpected,
	verifyTurnstile = passesTurnstile,
	requestSweep = acceptsSweep,
	embed = embeddingNotExpected,
	agent = agentNotExpected,
	consumeSearchTurn = createSearchTurnLimit(database, {}),
	consumeMostNeeded = createMostNeededLimit(database, {}),
	tokenBudget = createSearchTokenBudget(database, {}),
	transcriptSigner = createHmacSigner("test-transcript-key"),
	...overrides
}: TestAppOverrides = {}) => {
	return createApp({
		isDatabaseReachable: createDatabaseProbe(database),
		openAnalytics: createPostHogAnalytics({
			key: undefined,
			host: "http://posthog.invalid",
		}),
		submitIntention: createSubmitIntention({
			database,
			moderate,
			verifyTurnstile,
			consumeSubmissionLimit: createSubmissionLimit(database, {}),
			requestSweep,
		}),
		findFollowUp: createFindFollowUp({
			database,
			countCommitments: createCountCommitments({ database }),
		}),
		search: createSearch({
			database,
			embed,
			agent,
			transcriptSigner,
			verifyTurnstile,
			consumeSearchTurn,
			tokenBudget,
		}),
		commit: createCommit({ database }),
		suggestMostNeeded: createSuggestMostNeeded({
			database,
			consumeMostNeeded,
		}),
		...overrides,
	});
};
