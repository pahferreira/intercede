import type { Analytics } from "../../platform/analytics-port";
import type { Result } from "../../platform/result";

export type TranslationUnavailable = { kind: "translation_unavailable" };

export type Translate = (
	text: string,
	analytics: Analytics,
) => Promise<Result<string, TranslationUnavailable>>;
