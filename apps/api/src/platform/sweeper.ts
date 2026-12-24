import {
	InvokeCommand,
	LambdaClient,
	type LambdaClientConfig,
} from "@aws-sdk/client-lambda";
import type { RequestSweep } from "./sweeper-port";

type Env = Record<string, string | undefined>;

export const requireSweeperFunctionName = (env: Env = process.env) => {
	const functionName = env.SWEEPER_FUNCTION_NAME;
	if (!functionName) {
		throw new Error("SWEEPER_FUNCTION_NAME is not set");
	}
	return functionName;
};

type LambdaSweepRequestOptions = LambdaClientConfig & {
	functionName: string;
	timeoutMs?: number;
};

export const createLambdaSweepRequest = ({
	functionName,
	timeoutMs = 3_000,
	...options
}: LambdaSweepRequestOptions): RequestSweep => {
	const client = new LambdaClient({ maxAttempts: 2, ...options });
	return async () => {
		try {
			await client.send(
				new InvokeCommand({
					FunctionName: functionName,
					InvocationType: "Event",
				}),
				{ abortSignal: AbortSignal.timeout(timeoutMs) },
			);
			return { ok: true, value: undefined };
		} catch (error) {
			return { ok: false, error };
		}
	};
};
