import type { Suggestion } from "@intercede/api";

export type Translation = Pick<
	Extract<Suggestion, { translatedFrom: unknown }>,
	"original" | "translatedFrom"
>;

export const translationOf = (
	suggestion: Suggestion,
): Translation | undefined => {
	return "translatedFrom" in suggestion ? suggestion : undefined;
};
