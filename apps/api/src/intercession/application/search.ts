import type { Analytics } from "../../platform/analytics-port";
import type { Database } from "../../platform/database";
import type { ConsumeRateLimit } from "../../platform/rate-limit-port";
import type { Result } from "../../platform/result";
import type { Signer } from "../../platform/signature-port";
import type { TokenBudget } from "../../platform/token-budget-port";
import type { VerifyTurnstile } from "../../platform/turnstile-port";
import {
	countUnattendedInCatalog,
	findFallbackInCatalog,
} from "../adapters/persistence/catalog-store";
import { recordSuggestions } from "../adapters/persistence/suggestion-store";
import {
	type FoundIntention,
	maxFindIntentionsCalls,
	maxRefinements,
	toSuggestions,
} from "../domain/presentation";
import {
	internalError,
	SearchErrorReason,
	type SearchEvent,
	searchError,
	toMatch,
} from "../domain/search-event";
import type { Embed } from "./embed";
import { createFindIntentions } from "./find-intentions";
import {
	AgentEventType,
	type Clarification,
	canAskClarifyingQuestion,
	type FindIntentionsCall,
	type FindIntentionsResult,
	type SearchAgent,
	type TranscriptTurn,
} from "./search-agent";

export type SignedClarification = Clarification & { signature: string };

export type SignedTranscript = { turns: TranscriptTurn[]; signature: string };

type SearchRequest = {
	entry: string;
	turnstileToken?: string;
	clarification?: SignedClarification;
	transcript?: SignedTranscript;
	visitorId: string;
};

export type Search = (
	request: SearchRequest,
	analytics: Analytics,
) => AsyncIterable<SearchEvent>;

type SearchDeps = {
	database: Database;
	embed: Embed;
	agent: SearchAgent;
	transcriptSigner: Signer;
	verifyTurnstile: VerifyTurnstile;
	consumeSearchTurn: ConsumeRateLimit;
	tokenBudget: TokenBudget;
};

const questionPayloadOf = (
	visitorId: string,
	entry: string,
	question: string,
) => {
	return JSON.stringify([visitorId, entry, question]);
};

const transcriptPayloadOf = (visitorId: string, turns: TranscriptTurn[]) => {
	return JSON.stringify([
		"transcript",
		visitorId,
		turns.map(({ entry, clarification, note, suggestions }) => [
			entry,
			clarification ? [clarification.question, clarification.answer] : null,
			note,
			suggestions.map(({ intentionId, text, whyNote }) => [
				intentionId,
				text,
				whyNote ?? null,
			]),
		]),
	]);
};

export const createSearch = ({
	database,
	embed,
	agent,
	transcriptSigner,
	verifyTurnstile,
	consumeSearchTurn,
	tokenBudget,
}: SearchDeps): Search => {
	const findInCatalog = createFindIntentions({ database, embed });

	const refusalOf = async ({
		entry,
		turnstileToken,
		clarification,
		transcript,
		visitorId,
	}: SearchRequest) => {
		if (transcript) {
			const conversation = transcriptPayloadOf(visitorId, transcript.turns);
			if (
				clarification ||
				!transcriptSigner.verify(conversation, transcript.signature)
			) {
				return SearchErrorReason.InvalidTranscript;
			}
		} else if (clarification) {
			const transcript = questionPayloadOf(
				visitorId,
				entry,
				clarification.question,
			);
			if (!transcriptSigner.verify(transcript, clarification.signature)) {
				return SearchErrorReason.InvalidTranscript;
			}
		} else if (
			turnstileToken === undefined ||
			!(await verifyTurnstile(turnstileToken))
		) {
			return SearchErrorReason.VerificationFailed;
		}
		if (
			(await tokenBudget.isSpent()) ||
			!(await consumeSearchTurn(visitorId))
		) {
			return SearchErrorReason.LimitReached;
		}
		return undefined;
	};

	const searchTurn = async function* (
		{
			entry,
			clarification: signed,
			transcript: signedTranscript,
			visitorId,
		}: SearchRequest,
		analytics: Analytics,
	): AsyncGenerator<SearchEvent> {
		const clarification = signed && {
			question: signed.question,
			answer: signed.answer,
		};
		const transcript = signedTranscript?.turns ?? [];
		let note = "";
		yield { type: "status", data: { status: "searching" } };
		const steps: FindIntentionsResult[][] = [];
		const found: FoundIntention[] = [];

		let searchesLeft = maxFindIntentionsCalls;

		const findIntentions = async (
			call: FindIntentionsCall,
		): Promise<Result<FindIntentionsResult, "embedding_failed">> => {
			if (searchesLeft === 0)
				return {
					ok: true,
					value: { call, outcome: { kind: "limit_reached" } },
				};
			searchesLeft -= 1;
			const intentions = await findInCatalog(
				{ query: call.query, language: call.language, visitorId },
				analytics,
			);
			if (!intentions.ok) return { ok: false, error: "embedding_failed" };
			found.push(...intentions.value);
			return {
				ok: true,
				value: {
					call,
					outcome: { kind: "found", intentions: intentions.value },
				},
			};
		};

		while (true) {
			const mustPresent = searchesLeft === 0;
			let calls: FindIntentionsCall[] | undefined;
			for await (const event of agent(
				{ transcript, entry, clarification, steps, mustPresent },
				analytics,
			)) {
				switch (event.type) {
					case AgentEventType.NoteDelta:
						note += event.text;
						yield { type: "note_delta", data: { text: event.text } };
						break;
					case AgentEventType.FindIntentions:
						calls = event.calls;
						break;
					case AgentEventType.PresentSuggestions: {
						const presented = toSuggestions(event.suggestions, found);
						const language = steps.flat().at(-1)?.call.language;
						const now = new Date();
						const fallback =
							presented.length === 0 && language !== undefined
								? await findFallbackInCatalog(database, language, now)
								: undefined;
						const suggestions = fallback ?? presented;
						const shownIds = suggestions.map(
							(suggestion) => suggestion.intentionId,
						);
						await recordSuggestions(database, visitorId, shownIds);
						const unattended = await countUnattendedInCatalog(
							database,
							shownIds,
							now,
						);
						const turns = [
							...transcript,
							{
								entry,
								...(clarification && { clarification }),
								note,
								suggestions,
							},
						];
						yield {
							type: "suggestions",
							data: {
								match: toMatch(fallback),
								suggestions,
								unattended,
								...(transcript.length < maxRefinements && {
									signature: transcriptSigner.sign(
										transcriptPayloadOf(visitorId, turns),
									),
								}),
							},
						};
						yield { type: "done", data: {} };
						return;
					}
					case AgentEventType.AskClarifyingQuestion: {
						if (!canAskClarifyingQuestion({ transcript, clarification })) {
							yield internalError;
							return;
						}
						const question = event.question.trim();
						yield {
							type: "question",
							data: {
								question,
								signature: transcriptSigner.sign(
									questionPayloadOf(visitorId, entry, question),
								),
							},
						};
						yield { type: "done", data: {} };
						return;
					}
					case AgentEventType.Unavailable:
						yield internalError;
						return;
				}
			}
			if (!calls || mustPresent) {
				yield internalError;
				return;
			}
			const results: FindIntentionsResult[] = [];
			for (const call of calls) {
				const result = await findIntentions(call);
				if (!result.ok) {
					yield internalError;
					return;
				}
				results.push(result.value);
			}
			steps.push(results);
		}
	};

	return async function* (request, analytics): AsyncGenerator<SearchEvent> {
		const refusal = await refusalOf(request);
		if (refusal) {
			yield searchError(refusal);
			return;
		}
		let tokens = 0;
		const metered: Analytics = {
			captureException: (error) => analytics.captureException(error),
			captureLlmGeneration: (generation) => {
				tokens += generation.inputTokens + generation.outputTokens;
				analytics.captureLlmGeneration(generation);
			},
			shutdown: () => analytics.shutdown(),
		};
		try {
			yield* searchTurn(request, metered);
		} finally {
			if (tokens > 0) await tokenBudget.spend(tokens);
		}
	};
};
