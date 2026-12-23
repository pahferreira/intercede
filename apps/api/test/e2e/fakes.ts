import type { Moderate } from "../../src/intentions";
import type { Embed, SearchAgent, Translate } from "../../src/intercession";
import { embeddingDimensions } from "../../src/intercession/application/embed";
import {
	AgentEventType,
	canAskClarifyingQuestion,
} from "../../src/intercession/application/search-agent";
import { maxSuggestions } from "../../src/intercession/domain/presentation";
import type { Analytics } from "../../src/platform/analytics-port";
import type { VerifyTurnstile } from "../../src/platform/turnstile-port";
import {
	clarifyingQuestion,
	markerPhrases,
	turnstileTokenPrefix,
} from "./contract";

const shortestMeaningfulWord = 4;

const wordsOf = (text: string) => {
	return (text.toLowerCase().match(/\p{L}+/gu) ?? []).filter(
		(word) => word.length >= shortestMeaningfulWord,
	);
};

const dimensionOf = (word: string) => {
	return Number(Bun.hash.crc32(word)) % embeddingDimensions;
};

export const embedByWords: Embed = async (text) => {
	const words = wordsOf(text);
	const embedding = new Array<number>(embeddingDimensions).fill(0);
	for (const word of words.length > 0 ? words : [text]) {
		embedding[dimensionOf(word)] = 1;
	}
	const length = Math.hypot(...embedding);
	return { ok: true, value: embedding.map((value) => value / length) };
};

export const moderateByPhrase: Moderate = async (text) => {
	return {
		ok: true,
		value: text.includes(markerPhrases.rejected)
			? { publishable: false, reasons: ["spam"] }
			: { publishable: true, language: "en" },
	};
};

export const translateToSameText: Translate = async (text) => {
	return { ok: true, value: text };
};

export const verifyFakeTurnstile: VerifyTurnstile = async (token) => {
	return token.startsWith(turnstileTokenPrefix);
};

export const scriptedAgent: SearchAgent = async function* (turn) {
	if (
		turn.entry.includes(markerPhrases.unclear) &&
		canAskClarifyingQuestion(turn)
	) {
		yield {
			type: AgentEventType.AskClarifyingQuestion,
			question: clarifyingQuestion,
		};
		return;
	}
	const query = turn.clarification?.answer ?? turn.entry;
	if (turn.steps.length === 0) {
		yield {
			type: AgentEventType.FindIntentions,
			calls: [{ id: "find-1", query, language: "en" }],
		};
		return;
	}
	const found = turn.steps
		.flat()
		.flatMap(({ outcome }) =>
			outcome.kind === "found" ? outcome.intentions : [],
		);
	yield { type: AgentEventType.NoteDelta, text: "These people are waiting " };
	yield { type: AgentEventType.NoteDelta, text: "for your prayer." };
	yield {
		type: AgentEventType.PresentSuggestions,
		suggestions: found.slice(0, maxSuggestions).map(({ intentionId }) => ({
			intentionId,
			whyNote: `Matches: ${query}`,
		})),
	};
};

export const localAnalytics: Analytics = {
	captureException: (error) => console.error(error),
	captureLlmGeneration: () => {},
	shutdown: async () => {},
};
