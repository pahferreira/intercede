import { expect, test } from "bun:test";
import { Readable } from "node:stream";
import {
	createLambdaSweepRequest,
	requireSweeperFunctionName,
} from "./sweeper";

type HttpRequest = {
	method: string;
	hostname: string;
	path: string;
	headers: Record<string, string>;
	body?: unknown;
};

const fakeLambda = (statusCode: number, body = "") => {
	const requests: HttpRequest[] = [];
	const requestHandler = {
		handle: async (request: HttpRequest) => {
			requests.push(request);
			return {
				response: {
					statusCode,
					headers: { "content-type": "application/json" },
					body: Readable.from([Buffer.from(body)]),
				},
			};
		},
	};
	return { requests, requestHandler };
};

const requestSweepFrom = (
	requestHandler: ReturnType<typeof fakeLambda>["requestHandler"],
) => {
	return createLambdaSweepRequest({
		functionName: "intercede-sweeper",
		region: "us-east-1",
		credentials: { accessKeyId: "AKIATEST", secretAccessKey: "secret" },
		maxAttempts: 1,
		requestHandler,
	});
};

test("a sweep request invokes the sweeper asynchronously, with no payload", async () => {
	const lambda = fakeLambda(202);

	const requested = await requestSweepFrom(lambda.requestHandler)();

	expect(requested).toEqual({ ok: true, value: undefined });
	expect(lambda.requests).toHaveLength(1);
	const [request] = lambda.requests;
	expect(request?.method).toBe("POST");
	expect(request?.hostname).toBe("lambda.us-east-1.amazonaws.com");
	expect(request?.path).toBe(
		"/2015-03-31/functions/intercede-sweeper/invocations",
	);
	expect(request?.headers["x-amz-invocation-type"]).toBe("Event");
	expect(request?.body).toBeUndefined();
});

test("a refused invocation comes back as a failure", async () => {
	const lambda = fakeLambda(403, JSON.stringify({ Message: "not authorized" }));

	const requested = await requestSweepFrom(lambda.requestHandler)();

	expect(requested).toEqual({ ok: false, error: expect.any(Error) });
});

test("an invocation Lambda never answers is given up on", async () => {
	const requestSweep = createLambdaSweepRequest({
		functionName: "intercede-sweeper",
		region: "us-east-1",
		credentials: { accessKeyId: "AKIATEST", secretAccessKey: "secret" },
		timeoutMs: 20,
		requestHandler: {
			handle: (
				_request: unknown,
				{ abortSignal }: { abortSignal: AbortSignal },
			) =>
				new Promise<never>((_resolve, reject) => {
					abortSignal.addEventListener("abort", () =>
						reject(abortSignal.reason),
					);
				}),
		},
	});

	expect(await requestSweep()).toEqual({
		ok: false,
		error: expect.anything(),
	});
});

test("requireSweeperFunctionName reads SWEEPER_FUNCTION_NAME and throws when it is unset", () => {
	expect(
		requireSweeperFunctionName({ SWEEPER_FUNCTION_NAME: "intercede-sweeper" }),
	).toBe("intercede-sweeper");
	expect(() => requireSweeperFunctionName({})).toThrow("SWEEPER_FUNCTION_NAME");
});
