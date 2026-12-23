import type { Language } from "../../intentions";

export const translated = {
	from: "pt",
	into: "en",
} as const satisfies Record<string, Language>;
