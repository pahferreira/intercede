export type LlmGeneration = {
	model: string;
	inputTokens: number;
	outputTokens: number;
	latencyMs: number;
	costUsd: number;
};

export type ExceptionProperties = Record<string, string | number | string[]>;

export type Analytics = {
	captureException: (error: unknown, properties?: ExceptionProperties) => void;
	captureLlmGeneration: (generation: LlmGeneration) => void;
	shutdown: () => Promise<void>;
};

export type OpenAnalytics = () => Analytics;

export type AnalyticsEnv = { Variables: { analytics: Analytics } };
