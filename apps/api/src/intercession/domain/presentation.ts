import type { Language } from "../../intentions";
import type { Suggestion } from "./search-event";

export const maxFindIntentionsCalls = 3;
export const maxSuggestions = 5;
export const maxRefinements = 2;
export const suggestionWindowHours = 24;

export type FoundIntention = {
	intentionId: string;
	text: string;
	original?: string;
	translatedFrom?: Language;
};

export type PresentedSuggestion = { intentionId: string; whyNote: string };

export const toSuggestions = (
	presented: PresentedSuggestion[],
	found: FoundIntention[],
): Suggestion[] => {
	const foundById = new Map<string, FoundIntention>();
	for (const intention of found) {
		if (!foundById.has(intention.intentionId))
			foundById.set(intention.intentionId, intention);
	}
	const suggestions = new Map<string, Suggestion>();
	for (const { intentionId, whyNote } of presented) {
		const intention = foundById.get(intentionId);
		if (intention === undefined || suggestions.has(intentionId)) continue;
		suggestions.set(intentionId, { ...intention, whyNote });
	}
	return [...suggestions.values()].slice(0, maxSuggestions);
};
