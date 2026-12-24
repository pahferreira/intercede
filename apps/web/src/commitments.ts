import type { Suggestion } from "@intercede/api";
import { readStoredJson } from "./stored-json";

const storageKey = "intercede.commitments";

export function rememberCommitments(commitments: Suggestion[]) {
	sessionStorage.setItem(storageKey, JSON.stringify(commitments));
}

function isSuggestion(value: unknown): value is Suggestion {
	const candidate = value as Partial<Suggestion> | null;
	return (
		typeof candidate?.intentionId === "string" &&
		typeof candidate.text === "string"
	);
}

export function rememberedCommitments(): Suggestion[] {
	const stored = readStoredJson(sessionStorage, storageKey);
	return Array.isArray(stored) ? stored.filter(isSuggestion) : [];
}
