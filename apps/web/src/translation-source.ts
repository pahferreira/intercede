import type { Suggestion } from "@intercede/api";

export type TranslationSource = Pick<
	Extract<Suggestion, { translatedFrom: unknown }>,
	"original" | "translatedFrom"
>;

export const translationSourceOf = (
	suggestion: Suggestion,
): TranslationSource | undefined => {
	return "translatedFrom" in suggestion ? suggestion : undefined;
};
