import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import type { Language } from "../intentions";
import { createRateLimit } from "../platform/rate-limit";
import { createHmacSigner } from "../platform/signature";
import { createDailyTokenBudget } from "../platform/token-budget";
import type { VerifyTurnstile } from "../platform/turnstile-port";
import { putInCatalog } from "./adapters/persistence/catalog-store";
import { recordCommitments } from "./adapters/persistence/commitment-store";
import { suggestions } from "./adapters/persistence/schema";
import { type Embed, embeddingDimensions } from "./application/embed";
import type {
	AgentEvent,
	SearchAgent,
	SearchAgentTurn,
} from "./application/search-agent";
import type { SearchEvent } from "./domain/search-event";

const queryAxis = 0;

const embeddingAt = (position: number) => {
	return Array.from({ length: embeddingDimensions }, (_, index) =>
		index === position ? 1 : 0,
	);
};

const embedsQuery: Embed = async () => {
	return {
		ok: true,
		value: embeddingAt(queryAxis),
	};
};

let ownAxis = queryAxis;

const embeddingWithSimilarity = (similarity: number) => {
	ownAxis += 1;
	const embedding = embeddingAt(ownAxis).map(
		(value) => value * Math.sqrt(1 - similarity ** 2),
	);
	embedding[queryAxis] = similarity;
	return embedding;
};

type CatalogOptions = {
	language?: Language;
	original?: boolean;
	publishedAt?: Date;
};

const inCatalog = async (
	intentionId: string,
	text: string,
	similarity = 0.9,
	{
		language = "en",
		original = true,
		publishedAt = new Date(),
	}: CatalogOptions = {},
) => {
	await putInCatalog(testDatabase(), {
		intentionId,
		text,
		language,
		original,
		embedding: embeddingWithSimilarity(similarity),
		publishedAt,
	});
};

const daysAgo = (days: number) => {
	return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
};

const brotherJob = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a61";

const scripted = (...steps: AgentEvent[][]): SearchAgent => {
	return async function* () {
		const step = steps.shift() ?? [];
		yield* step;
	};
};

type SignedClarification = {
	question: string;
	answer: string;
	signature: string;
};

type Turn = {
	turnstileToken?: string;
	clarification?: SignedClarification;
	transcript?: { turns: unknown[]; signature?: string };
};

const send = (
	app: ReturnType<typeof createTestApp>,
	entry: string,
	headers: Record<string, string> = {},
	turn: Turn = { turnstileToken: "turnstile-token" },
) => {
	return app.request("/api/search", {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify({ entry, ...turn }),
	});
};

const eventsOf = async (response: Response): Promise<SearchEvent[]> => {
	return (await response.text())
		.split("\n\n")
		.filter((frame) => frame.trim() !== "")
		.map((frame) => {
			const type = /^event: (.+)$/m.exec(frame)?.[1];
			const data = /^data: (.+)$/m.exec(frame)?.[1];
			return { type, data: JSON.parse(data ?? "null") } as SearchEvent;
		});
};

test("an Entry streams the note and the Suggestions found in the Catalog", async () => {
	await inCatalog(brotherJob, "For my brother's new job");
	const app = createTestApp({
		embed: embedsQuery,
		agent: scripted(
			[
				{
					type: "find_intentions",
					calls: [{ id: "c1", query: "a new job", language: "en" }],
				},
			],
			[
				{ type: "note_delta", text: "These are " },
				{ type: "note_delta", text: "about work." },
				{
					type: "present_suggestions",
					suggestions: [{ intentionId: brotherJob, whyNote: "About work" }],
				},
			],
		),
	});

	const response = await send(app, "Someone looking for work");

	expect(response.status).toBe(200);
	expect(response.headers.get("content-type")).toContain("text/event-stream");
	expect(await eventsOf(response)).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "note_delta", data: { text: "These are " } },
		{ type: "note_delta", data: { text: "about work." } },
		{
			type: "suggestions",
			data: {
				match: "close",
				suggestions: [
					{
						intentionId: brotherJob,
						text: "For my brother's new job",
						whyNote: "About work",
					},
				],
				unattended: 0,
				signature: expect.any(String),
			},
		},
		{ type: "done", data: {} },
	]);
});

test("an Entry too vague to search gets the agent's Clarifying Question", async () => {
	const app = createTestApp({
		agent: scripted([
			{
				type: "ask_clarifying_question",
				question: "Who would you like to pray for?",
			},
		]),
	});

	const response = await send(app, "pray");

	expect(await eventsOf(response)).toEqual([
		{ type: "status", data: { status: "searching" } },
		{
			type: "question",
			data: {
				question: "Who would you like to pray for?",
				signature: expect.any(String),
			},
		},
		{ type: "done", data: {} },
	]);
});

const clarified = {
	question: "Who would you like to pray for?",
	answer: "My sister, she is sick",
};

const asksFirst = (agent: SearchAgent): SearchAgent => {
	return async function* (turn, analytics) {
		if (!turn.clarification) {
			yield {
				type: "ask_clarifying_question",
				question: `  ${clarified.question}\n`,
			};
			return;
		}
		yield* agent(turn, analytics);
	};
};

const visitorCookieOf = (response: Response) => {
	return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
};

const asked = async (app: ReturnType<typeof createTestApp>, entry: string) => {
	const response = await send(app, entry);
	const cookie = visitorCookieOf(response);
	const question = (await eventsOf(response)).find(
		(event) => event.type === "question",
	);
	if (question?.type !== "question") throw new Error("the agent did not ask");
	return {
		cookie,
		clarification: {
			question: question.data.question,
			answer: clarified.answer,
			signature: question.data.signature,
		},
	};
};

const answer = async (app: ReturnType<typeof createTestApp>, entry: string) => {
	const { cookie, clarification } = await asked(app, entry);
	return send(app, entry, { cookie }, { clarification });
};

test("the answer to the Clarifying Question continues the turn with the Entry", async () => {
	const turns: SearchAgentTurn[] = [];
	const app = createTestApp({
		agent: asksFirst(async function* (turn) {
			turns.push(structuredClone(turn));
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});

	const response = await answer(app, "pray");

	expect(await eventsOf(response)).toEqual([
		{ type: "status", data: { status: "searching" } },
		{
			type: "suggestions",
			data: {
				match: "close",
				suggestions: [],
				unattended: 0,
				signature: expect.any(String),
			},
		},
		{ type: "done", data: {} },
	]);
	expect(turns).toEqual([
		{
			transcript: [],
			entry: "pray",
			clarification: clarified,
			steps: [],
			mustPresent: false,
		},
	]);
});

test.each<[string, VerifyTurnstile, Turn]>([
	["fails Turnstile", async () => false, { turnstileToken: "turnstile-token" }],
	["has no Turnstile token", async () => true, {}],
])(
	"an Entry that %s is refused before the agent runs",
	async (_, verifyTurnstile, turn) => {
		const app = createTestApp({ verifyTurnstile });

		const response = await send(app, "Someone looking for work", {}, turn);

		expect(await eventsOf(response)).toEqual([
			{ type: "error", data: { reason: "verification_failed" } },
		]);
	},
);

test("the Entry's Turnstile token is verified, and the answer needs none", async () => {
	const tokens: string[] = [];
	const app = createTestApp({
		verifyTurnstile: async (token) => {
			tokens.push(token);
			return true;
		},
		agent: asksFirst(async function* () {
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});

	const events = await eventsOf(await answer(app, "pray"));

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
	expect(tokens).toEqual(["turnstile-token"]);
});

const turnsPerHour = (limit: number) => {
	return createRateLimit(testDatabase(), {
		action: "search_turn",
		per: "hour",
		limit,
	});
};

test("a Visitor past their search turns for the hour is refused, and the agent never runs", async () => {
	let agentCalls = 0;
	const app = createTestApp({
		consumeSearchTurn: turnsPerHour(1),
		agent: async function* () {
			agentCalls += 1;
			yield { type: "present_suggestions", suggestions: [] };
		},
	});
	const first = await send(app, "Someone looking for work");
	const cookie = visitorCookieOf(first);
	await eventsOf(first);

	const response = await send(app, "Someone else", { cookie });

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "limit_reached" } },
	]);
	expect(agentCalls).toBe(1);
});

test("answering a Clarifying Question counts as a search turn", async () => {
	let answeredTurns = 0;
	const app = createTestApp({
		consumeSearchTurn: turnsPerHour(1),
		agent: asksFirst(async function* () {
			answeredTurns += 1;
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});

	expect(await eventsOf(await answer(app, "pray"))).toEqual([
		{ type: "error", data: { reason: "limit_reached" } },
	]);
	expect(answeredTurns).toBe(0);
});

test("the search turn limit is per Visitor", async () => {
	const app = createTestApp({
		consumeSearchTurn: turnsPerHour(1),
		agent: scripted(
			[{ type: "present_suggestions", suggestions: [] }],
			[{ type: "present_suggestions", suggestions: [] }],
		),
	});
	await eventsOf(await send(app, "Someone looking for work"));

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
});

const spending = (tokens: number): SearchAgent => {
	return async function* (_, analytics) {
		analytics.captureLlmGeneration({
			model: "fake",
			inputTokens: tokens - 10,
			outputTokens: 10,
			latencyMs: 1,
			costUsd: 0,
		});
		yield { type: "present_suggestions", suggestions: [] };
	};
};

test("once the day's token budget is spent, every Visitor is refused and the agent never runs", async () => {
	let agentCalls = 0;
	const spend = spending(100);
	const app = createTestApp({
		tokenBudget: createDailyTokenBudget(testDatabase(), { limit: 100 }),
		agent: (turn, analytics) => {
			agentCalls += 1;
			return spend(turn, analytics);
		},
	});
	await eventsOf(await send(app, "Someone looking for work"));

	const response = await send(app, "Someone else");

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "limit_reached" } },
	]);
	expect(agentCalls).toBe(1);
});

test("searches go on while the day's token budget is not spent", async () => {
	const app = createTestApp({
		tokenBudget: createDailyTokenBudget(testDatabase(), { limit: 100 }),
		agent: spending(99),
	});
	await eventsOf(await send(app, "Someone looking for work"));

	const events = await eventsOf(await send(app, "Someone else"));

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
});

type Tampering = { entry?: string; question?: string; signature?: string };

test.each<[string, Tampering]>([
	["a question the agent did not ask", { question: "Who is it for, really?" }],
	["another Entry", { entry: "something else" }],
	["a made-up signature", { signature: "forged" }],
])(
	"an answer replayed with %s is refused before the agent runs",
	async (_, tampered) => {
		let agentCalls = 0;
		const app = createTestApp({
			agent: asksFirst(async function* () {
				agentCalls += 1;
				yield { type: "present_suggestions", suggestions: [] };
			}),
		});
		const { cookie, clarification } = await asked(app, "pray");

		const { entry = "pray", ...changed } = tampered;

		const response = await send(
			app,
			entry,
			{ cookie },
			{ clarification: { ...clarification, ...changed } },
		);

		expect(await eventsOf(response)).toEqual([
			{ type: "error", data: { reason: "invalid_transcript" } },
		]);
		expect(agentCalls).toBe(0);
	},
);

test("an answer sent after the signed Clarifying Question has expired is refused", async () => {
	const clock = { now: new Date("2026-11-18T09:00:00Z") };
	const app = createTestApp({
		transcriptSigner: createHmacSigner("test-transcript-key", {
			now: () => clock.now,
		}),
		agent: asksFirst(async function* () {
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});
	const { cookie, clarification } = await asked(app, "pray");

	clock.now = new Date("2026-11-18T09:15:01Z");
	const response = await send(app, "pray", { cookie }, { clarification });

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "invalid_transcript" } },
	]);
});

test("an answer sent while the signed Clarifying Question is fresh goes on", async () => {
	const clock = { now: new Date("2026-11-18T09:00:00Z") };
	const app = createTestApp({
		transcriptSigner: createHmacSigner("test-transcript-key", {
			now: () => clock.now,
		}),
		agent: asksFirst(async function* () {
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});
	const { cookie, clarification } = await asked(app, "pray");

	clock.now = new Date("2026-11-18T09:14:59Z");
	const events = await eventsOf(
		await send(app, "pray", { cookie }, { clarification }),
	);

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
});

test("an answer signed for another Visitor is refused", async () => {
	const app = createTestApp({
		agent: asksFirst(async function* () {
			yield { type: "present_suggestions", suggestions: [] };
		}),
	});
	const { clarification } = await asked(app, "pray");
	const { cookie: otherVisitor } = await asked(app, "pray");

	const response = await send(
		app,
		"pray",
		{ cookie: otherVisitor },
		{ clarification },
	);

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "invalid_transcript" } },
	]);
});

test("an agent asking a second Clarifying Question ends the stream with an error", async () => {
	const app = createTestApp({
		agent: asksFirst(
			scripted([
				{ type: "ask_clarifying_question", question: "And who else?" },
			]),
		),
	});

	const response = await answer(app, "pray");

	expect(await eventsOf(response)).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
});

test.each([
	["an empty answer", { ...clarified, answer: "  " }],
	[
		"an answer longer than 1000 characters",
		{ ...clarified, answer: "a".repeat(1001) },
	],
	["an empty question", { ...clarified, question: "" }],
])(
	"a Clarification with %s is refused before the agent runs",
	async (_, clarification) => {
		const app = createTestApp();

		const response = await send(
			app,
			"pray",
			{},
			{ clarification: { ...clarification, signature: "signature" } },
		);

		expect(response.status).toBe(400);
	},
);

const searched = async (
	app: ReturnType<typeof createTestApp>,
	entry: string,
	headers: Record<string, string> = {},
	turn: Turn = { turnstileToken: "turnstile-token" },
) => {
	const response = await send(app, entry, headers, turn);
	const events = await eventsOf(response);
	const note = events
		.flatMap((event) => (event.type === "note_delta" ? [event.data.text] : []))
		.join("");
	const presented = events.find((event) => event.type === "suggestions");
	if (presented?.type !== "suggestions") throw new Error("nothing presented");
	return {
		cookie: headers.cookie ?? visitorCookieOf(response),
		events,
		turn: {
			entry,
			...(turn.clarification && {
				clarification: {
					question: turn.clarification.question,
					answer: turn.clarification.answer,
				},
			}),
			note,
			suggestions: presented.data.suggestions,
		},
		signature: presented.data.signature,
	};
};

const presentsBrotherJob = (): AgentEvent[][] => {
	return [
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "a new job", language: "en" }],
			},
		],
		[
			{ type: "note_delta", text: "These are about work." },
			{
				type: "present_suggestions",
				suggestions: [{ intentionId: brotherJob, whyNote: "About work" }],
			},
		],
	];
};

const presentsNothing: AgentEvent[] = [
	{ type: "present_suggestions", suggestions: [] },
];

test("a Refinement goes on from the signed transcript, with no Turnstile token, and the agent sees the earlier search", async () => {
	await inCatalog(brotherJob, "For my brother's new job");
	const tokens: string[] = [];
	const { agent, turns } = recordingTurns(
		...presentsBrotherJob(),
		presentsNothing,
	);
	const app = createTestApp({
		embed: embedsQuery,
		agent,
		verifyTurnstile: async (token) => {
			tokens.push(token);
			return true;
		},
	});
	const first = await searched(app, "Someone looking for work");

	const events = await eventsOf(
		await send(
			app,
			"More about family",
			{ cookie: first.cookie },
			{ transcript: { turns: [first.turn], signature: first.signature } },
		),
	);

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
	expect(first.turn).toEqual({
		entry: "Someone looking for work",
		note: "These are about work.",
		suggestions: [
			{
				intentionId: brotherJob,
				text: "For my brother's new job",
				whyNote: "About work",
			},
		],
	});
	expect(turns[2]).toEqual({
		transcript: [first.turn],
		entry: "More about family",
		steps: [],
		mustPresent: false,
	});
	expect(tokens).toEqual(["turnstile-token"]);
});

const refined = (
	app: ReturnType<typeof createTestApp>,
	refinement: string,
	earlier: Awaited<ReturnType<typeof searched>>,
	turns: unknown[],
) => {
	return searched(
		app,
		refinement,
		{ cookie: earlier.cookie },
		{ transcript: { turns, signature: earlier.signature } },
	);
};

test("after the second Refinement the transcript is no longer signed, and a third is refused before the agent runs", async () => {
	let agentCalls = 0;
	const app = createTestApp({
		agent: async function* () {
			agentCalls += 1;
			yield* presentsNothing;
		},
	});
	const entry = await searched(app, "Someone looking for work");
	const first = await refined(app, "More about family", entry, [entry.turn]);
	const second = await refined(app, "My cousin", first, [
		entry.turn,
		first.turn,
	]);

	const third = await send(
		app,
		"And her children",
		{ cookie: entry.cookie },
		{
			transcript: {
				turns: [entry.turn, first.turn, second.turn],
				signature: first.signature,
			},
		},
	);

	expect(entry.signature).toEqual(expect.any(String));
	expect(first.signature).toEqual(expect.any(String));
	expect(second.signature).toBeUndefined();
	expect(second.events.at(-1)).toEqual({ type: "done", data: {} });
	expect(await eventsOf(third)).toEqual([
		{ type: "error", data: { reason: "invalid_transcript" } },
	]);
	expect(agentCalls).toBe(3);
});

test.each<
	[string, (turn: Awaited<ReturnType<typeof searched>>["turn"]) => unknown]
>([
	["another Entry", (turn) => ({ ...turn, entry: "Something else" })],
	["a note the agent did not write", (turn) => ({ ...turn, note: "Forged" })],
	[
		"a Suggestion that was not shown",
		(turn) => ({
			...turn,
			suggestions: [{ intentionId: sisterExams, text: "Made up" }],
		}),
	],
	[
		"a Clarifying Question that was not asked",
		(turn) => ({ ...turn, clarification: { question: "Who?", answer: "Me" } }),
	],
])(
	"a Refinement replayed with %s is refused before the agent runs",
	async (_, tamper) => {
		await inCatalog(brotherJob, "For my brother's new job");
		let agentCalls = 0;
		const play = scripted(...presentsBrotherJob());
		const app = createTestApp({
			embed: embedsQuery,
			agent: (turn, analytics) => {
				agentCalls += 1;
				return play(turn, analytics);
			},
		});
		const entry = await searched(app, "Someone looking for work");

		const response = await send(
			app,
			"More about family",
			{ cookie: entry.cookie },
			{
				transcript: { turns: [tamper(entry.turn)], signature: entry.signature },
			},
		);

		expect(await eventsOf(response)).toEqual([
			{ type: "error", data: { reason: "invalid_transcript" } },
		]);
		expect(agentCalls).toBe(2);
	},
);

test("a Refinement signed for another Visitor is refused", async () => {
	const app = createTestApp({
		agent: scripted(presentsNothing, presentsNothing),
	});
	const entry = await searched(app, "Someone looking for work");
	const other = await searched(app, "Someone looking for work");

	const response = await send(
		app,
		"More about family",
		{ cookie: other.cookie },
		{ transcript: { turns: [entry.turn], signature: entry.signature } },
	);

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "invalid_transcript" } },
	]);
});

test("a Refinement that also answers a Clarifying Question is refused", async () => {
	const app = createTestApp({
		agent: asksFirst(async function* () {
			yield* presentsNothing;
		}),
	});
	const { cookie, clarification } = await asked(app, "pray");
	const answered = await searched(app, "pray", { cookie }, { clarification });

	const response = await send(
		app,
		"pray",
		{ cookie },
		{
			clarification,
			transcript: { turns: [answered.turn], signature: answered.signature },
		},
	);

	expect(await eventsOf(response)).toEqual([
		{ type: "error", data: { reason: "invalid_transcript" } },
	]);
});

test("answering the Clarifying Question does not use up a Refinement", async () => {
	const turns: SearchAgentTurn[] = [];
	const presents: SearchAgent = async function* (turn) {
		turns.push(structuredClone(turn));
		yield* presentsNothing;
	};
	const asksOnTheEntry = asksFirst(presents);
	const app = createTestApp({
		agent: (turn, analytics) => {
			return turn.transcript.length === 0
				? asksOnTheEntry(turn, analytics)
				: presents(turn, analytics);
		},
	});
	const { cookie, clarification } = await asked(app, "pray");
	const answered = await searched(app, "pray", { cookie }, { clarification });
	const first = await refined(app, "Her exams", answered, [answered.turn]);
	const second = await refined(app, "Also her friends", first, [
		answered.turn,
		first.turn,
	]);

	expect(first.signature).toEqual(expect.any(String));
	expect(second.events.at(-1)).toEqual({ type: "done", data: {} });
	expect(turns.at(-1)?.transcript).toEqual([
		{
			entry: "pray",
			clarification: clarified,
			note: "",
			suggestions: [],
		},
		{ entry: "Her exams", note: "", suggestions: [] },
	]);
});

test("an agent asking a Clarifying Question on a Refinement ends the stream with an error", async () => {
	const app = createTestApp({
		agent: scripted(presentsNothing, [
			{ type: "ask_clarifying_question", question: "Who exactly?" },
		]),
	});
	const entry = await searched(app, "Someone looking for work");

	const response = await send(
		app,
		"More about family",
		{ cookie: entry.cookie },
		{ transcript: { turns: [entry.turn], signature: entry.signature } },
	);

	expect(await eventsOf(response)).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
});

const keepsSearching = () => {
	const turns: SearchAgentTurn[] = [];
	const agent: SearchAgent = async function* (turn) {
		turns.push(structuredClone(turn));
		if (turn.mustPresent) {
			yield { type: "present_suggestions", suggestions: [] };
			return;
		}
		yield {
			type: "find_intentions",
			calls: [{ id: `c${turns.length}`, query: "a new job", language: "en" }],
		};
	};
	return { agent, turns };
};

const countingEmbeds = () => {
	const queries: string[] = [];
	const embed: Embed = async (text, analytics) => {
		queries.push(text);
		return embedsQuery(text, analytics);
	};
	return { embed, queries };
};

test("the agent may search the Catalog at most 3 times before it must present", async () => {
	const { agent, turns } = keepsSearching();
	const { embed, queries } = countingEmbeds();
	const app = createTestApp({ embed, agent });

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(queries).toHaveLength(3);
	expect(turns.map((turn) => turn.mustPresent)).toEqual([
		false,
		false,
		false,
		true,
	]);
	expect(events.at(-1)).toEqual({ type: "done", data: {} });
});

test("searches asked for past the limit are answered as limit reached, not run", async () => {
	const { agent, turns } = keepsSearching();
	const { embed, queries } = countingEmbeds();
	const app = createTestApp({
		embed,
		agent: async function* (turn, analytics) {
			if (turn.steps.length > 0) {
				yield* agent(turn, analytics);
				return;
			}
			turns.push(structuredClone(turn));
			yield {
				type: "find_intentions",
				calls: ["a", "b", "c", "d"].map((id) => ({
					id,
					query: "a new job",
					language: "en",
				})),
			};
		},
	});

	await eventsOf(await send(app, "Someone looking for work"));

	expect(queries).toHaveLength(3);
	expect(
		turns[1]?.steps[0]?.map((result) => [result.call.id, result.outcome.kind]),
	).toEqual([
		["a", "found"],
		["b", "found"],
		["c", "found"],
		["d", "limit_reached"],
	]);
	expect(turns[1]?.mustPresent).toBe(true);
});

test("an agent that will not present after its last search ends the stream with an error", async () => {
	let turns = 0;
	const app = createTestApp({
		embed: embedsQuery,
		agent: async function* () {
			turns += 1;
			yield {
				type: "find_intentions",
				calls: [{ id: `c${turns}`, query: "a new job", language: "en" }],
			};
		},
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(turns).toBe(4);
	expect(events).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
});

test("an agent that neither searches nor presents ends the stream with an error", async () => {
	const app = createTestApp({
		agent: scripted([{ type: "note_delta", text: "Hmm" }]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events.at(-1)).toEqual({
		type: "error",
		data: { reason: "internal" },
	});
});

const recordingTurns = (...steps: AgentEvent[][]) => {
	const turns: SearchAgentTurn[] = [];
	const play = scripted(...steps);
	const agent: SearchAgent = (turn, analytics) => {
		turns.push(structuredClone(turn));
		return play(turn, analytics);
	};
	return { agent, turns };
};

test("find_intentions answers with the nearest Catalog Intentions first", async () => {
	await inCatalog(
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a62",
		"For my sister's exams",
		0.6,
	);
	await inCatalog(brotherJob, "For my brother's new job", 0.9);
	const { agent, turns } = recordingTurns(
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "a new job", language: "en" }],
			},
		],
		[{ type: "present_suggestions", suggestions: [] }],
	);
	const app = createTestApp({ embed: embedsQuery, agent });

	await eventsOf(await send(app, "Someone looking for work"));

	expect(turns[1]?.steps[0]?.[0]?.outcome).toEqual({
		kind: "found",
		intentions: [
			{ intentionId: brotherJob, text: "For my brother's new job" },
			{
				intentionId: "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a62",
				text: "For my sister's exams",
			},
		],
	});
});

const foundBy = async (
	app: ReturnType<typeof createTestApp>,
	turns: SearchAgentTurn[],
	headers: Record<string, string> = {},
) => {
	await eventsOf(await send(app, "Someone looking for work", headers));
	const outcome = turns[1]?.steps[0]?.[0]?.outcome;
	return outcome?.kind === "found"
		? outcome.intentions.map((intention) => intention.intentionId)
		: [];
};

const searchesOnce = () => {
	return recordingTurns(
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "a new job", language: "en" }],
			},
		],
		[{ type: "present_suggestions", suggestions: [] }],
	);
};

const sisterExams = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a62";
const friendHealth = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a63";
const neighbourMove = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a65";

const visitor = "5a0f8f4c-1d2e-4b3a-8c9d-0e1f2a3b4c5d";

const committedBy = async (intentionId: string, count: number) => {
	for (let index = 0; index < count; index += 1) {
		await recordCommitments(testDatabase(), {
			visitorId: crypto.randomUUID(),
			intentionIds: [intentionId],
		});
	}
};

test("find_intentions leaves out Intentions below the minimum similarity", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.5);
	await inCatalog(sisterExams, "For my sister's exams", 0.1);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([brotherJob]);
});

test("find_intentions leaves out Intentions published more than 180 days ago", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.9, {
		publishedAt: daysAgo(181),
	});
	await inCatalog(sisterExams, "For my sister's exams", 0.5, {
		publishedAt: daysAgo(179),
	});
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([sisterExams]);
});

const inCatalogTranslated = async (
	intentionId: string,
	original: string,
	translation: string,
	similarity = 0.9,
	{ publishedAt = new Date() }: Pick<CatalogOptions, "publishedAt"> = {},
) => {
	await inCatalog(intentionId, original, similarity, {
		language: "pt",
		publishedAt,
	});
	await inCatalog(intentionId, translation, similarity, {
		language: "en",
		original: false,
		publishedAt,
	});
};

const motherHealth = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a66";

test("an English Entry with fewer than 5 relevant English Intentions gets them first, then relevant Translations", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.5);
	await inCatalog(sisterExams, "For my sister's exams", 0.4);
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
		0.9,
	);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([
		brotherJob,
		sisterExams,
		motherHealth,
	]);
});

test("an English Entry with 5 relevant English Intentions gets no Translations", async () => {
	for (const [index, id] of intentionIds.slice(0, 5).entries()) {
		await inCatalog(id, `For intention number ${index}`, 0.5);
	}
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
		0.9,
	);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect((await foundBy(app, turns)).toSorted()).toEqual(
		intentionIds.slice(0, 5),
	);
});

test("an English Entry with no relevant English Intentions gets relevant Translations only", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1);
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
		0.6,
	);
	await inCatalogTranslated(
		sisterExamsInPortuguese,
		"Pela prova da minha irmã",
		"For my sister's exam",
		0.1,
	);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([motherHealth]);
});

test("a Portuguese Entry never finds English Intentions or Translations", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.9);
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
		0.5,
	);
	const { agent, turns } = recordingTurns(
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "saúde", language: "pt" }],
			},
		],
		[{ type: "present_suggestions", suggestions: [] }],
	);
	const app = createTestApp({ embed: embedsQuery, agent });

	await eventsOf(await send(app, "Pela saúde"));

	expect(turns[1]?.steps[0]?.[0]?.outcome).toEqual({
		kind: "found",
		intentions: [
			{ intentionId: motherHealth, text: "Pela saúde da minha mãe" },
		],
	});
});

test("Intentions already suggested to this Visitor rank below fresh ones of similar fit, but are still found", async () => {
	const visitor = "5a0f8f4c-1d2e-4b3a-8c9d-0e1f2a3b4c5e";
	const otherVisitor = "5a0f8f4c-1d2e-4b3a-8c9d-0e1f2a3b4c5f";
	await inCatalog(brotherJob, "For my brother's new job", 0.95);
	await inCatalog(sisterExams, "For my sister's exams", 0.8);
	await inCatalog(friendHealth, "For my friend's health", 0.7);
	await testDatabase()
		.insert(suggestions)
		.values([
			{ visitorId: visitor, intentionId: brotherJob },
			{ visitorId: visitor, intentionId: sisterExams },
			{ visitorId: otherVisitor, intentionId: friendHealth },
		]);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(
		await foundBy(app, turns, { cookie: `intercede_visitor=${visitor}` }),
	).toEqual([brotherJob, friendHealth, sisterExams]);
});

test("an Unattended Intention ranks above a slightly more similar attended one", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.8);
	await inCatalog(sisterExams, "For my sister's exams", 0.75, {
		publishedAt: daysAgo(8),
	});
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([sisterExams, brotherJob]);
});

test("an Intention with one Commitment is never boosted", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.8);
	await inCatalog(sisterExams, "For my sister's exams", 0.75, {
		publishedAt: daysAgo(30),
	});
	await committedBy(sisterExams, 1);
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([brotherJob, sisterExams]);
});

test("an Intention published less than 7 days ago is not boosted", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.8);
	await inCatalog(sisterExams, "For my sister's exams", 0.75, {
		publishedAt: daysAgo(6),
	});
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([brotherJob, sisterExams]);
});

test("an Unattended Intention below the minimum similarity is never found", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.5);
	await inCatalog(sisterExams, "For my sister's exams", 0.2, {
		publishedAt: daysAgo(30),
	});
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(await foundBy(app, turns)).toEqual([brotherJob]);
});

test("an Unattended Intention already suggested to this Visitor still ranks below a fresh one of similar fit", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.78);
	await inCatalog(sisterExams, "For my sister's exams", 0.8, {
		publishedAt: daysAgo(30),
	});
	await testDatabase()
		.insert(suggestions)
		.values({ visitorId: visitor, intentionId: sisterExams });
	const { agent, turns } = searchesOnce();
	const app = createTestApp({ embed: embedsQuery, agent });

	expect(
		await foundBy(app, turns, { cookie: `intercede_visitor=${visitor}` }),
	).toEqual([brotherJob, sisterExams]);
});

const intentionIds = Array.from(
	{ length: 6 },
	(_, index) => `0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a7${index}`,
);

const suggestionsOf = (events: SearchEvent[]) => {
	return events.flatMap((event) =>
		event.type === "suggestions" ? event.data.suggestions : [],
	);
};

const suggestionIdsOf = (events: SearchEvent[]) => {
	return events.flatMap((event) =>
		event.type === "suggestions"
			? event.data.suggestions.map((suggestion) => suggestion.intentionId)
			: [],
	);
};

test("Suggestions only reference Intentions found in this request, once each, at most 5", async () => {
	for (const [index, id] of intentionIds.entries()) {
		await inCatalog(id, `For intention number ${index}`);
	}
	const hallucinated = "7d1c0b9e-0000-4000-8000-000000000000";
	const presented = [hallucinated, intentionIds[0] ?? "", ...intentionIds];
	const app = createTestApp({
		embed: embedsQuery,
		agent: scripted(
			[
				{
					type: "find_intentions",
					calls: [{ id: "c1", query: "anything", language: "en" }],
				},
			],
			[
				{
					type: "present_suggestions",
					suggestions: presented.map((intentionId) => ({
						intentionId,
						whyNote: "Fits",
					})),
				},
			],
		),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(suggestionIdsOf(events)).toEqual([
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a70",
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a71",
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a72",
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a73",
		"0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a74",
	]);
});

test("an Intention in the Catalog but not returned by find_intentions is never suggested", async () => {
	await inCatalog(brotherJob, "For my brother's new job");
	const app = createTestApp({
		agent: scripted([
			{
				type: "present_suggestions",
				suggestions: [{ intentionId: brotherJob, whyNote: "Fits" }],
			},
		]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(suggestionIdsOf(events)).toEqual([]);
});

const sisterExamsInPortuguese = "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a64";

test.each([
	["pt", "Alguém procurando trabalho", sisterExamsInPortuguese],
	["en", "Someone looking for work", brotherJob],
] as const)(
	"an Entry in %s only gets Suggestions in its own Language",
	async (language, entry, expected) => {
		await inCatalog(brotherJob, "For my brother's new job", 0.9, {
			language: "en",
		});
		await inCatalog(sisterExamsInPortuguese, "Pela prova da minha irmã", 0.9, {
			language: "pt",
		});
		const app = createTestApp({
			embed: embedsQuery,
			agent: scripted(
				[
					{
						type: "find_intentions",
						calls: [{ id: "c1", query: entry, language }],
					},
				],
				[
					{
						type: "present_suggestions",
						suggestions: [brotherJob, sisterExamsInPortuguese].map(
							(intentionId) => ({ intentionId, whyNote: "Fits" }),
						),
					},
				],
			),
		});

		const events = await eventsOf(await send(app, entry));

		expect(suggestionIdsOf(events)).toEqual([expected]);
	},
);

const searchesAndPresents = (
	suggested: string[],
	language: Language = "en",
) => {
	return scripted(
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "anything", language }],
			},
		],
		[
			{ type: "note_delta", text: "Nothing fits closely." },
			{
				type: "present_suggestions",
				suggestions: suggested.map((intentionId) => ({
					intentionId,
					whyNote: "Fits",
				})),
			},
		],
	);
};

test("with no close match, up to 5 Intentions with the fewest Commitments are suggested as a fallback", async () => {
	const commitmentCounts = [3, 0, 2, 1, 4, 5];
	for (const [index, id] of intentionIds.entries()) {
		await inCatalog(id, `For intention number ${index}`, 0.1);
		await committedBy(id, commitmentCounts[index] ?? 0);
	}
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "note_delta", data: { text: "Nothing fits closely." } },
		{
			type: "suggestions",
			data: {
				match: "fallback",
				suggestions: [1, 3, 2, 0, 4].map((index) => ({
					intentionId: intentionIds[index] ?? "",
					text: `For intention number ${index}`,
				})),
				unattended: 0,
				signature: expect.any(String),
			},
		},
		{ type: "done", data: {} },
	]);
});

test("Unattended Intentions lead the fallback, oldest first, before the fewest-committed ones", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1, {
		publishedAt: daysAgo(2),
	});
	await inCatalog(sisterExams, "For my sister's exams", 0.1, {
		publishedAt: daysAgo(10),
	});
	await inCatalog(friendHealth, "For my friend's health", 0.1, {
		publishedAt: daysAgo(20),
	});
	await inCatalog(neighbourMove, "For my neighbour's move", 0.1, {
		publishedAt: daysAgo(30),
	});
	await committedBy(neighbourMove, 1);
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(suggestionIdsOf(events)).toEqual([
		friendHealth,
		sisterExams,
		brotherJob,
		neighbourMove,
	]);
});

test("the fallback leaves out Intentions published more than 180 days ago", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1, {
		publishedAt: daysAgo(181),
	});
	await inCatalog(sisterExams, "For my sister's exams", 0.1, {
		publishedAt: daysAgo(10),
	});
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(suggestionIdsOf(events)).toEqual([sisterExams]);
});

const unattendedOf = (events: SearchEvent[]) => {
	const shown = events.find((event) => event.type === "suggestions");
	return shown?.type === "suggestions" ? shown.data.unattended : undefined;
};

test("the Suggestions event counts the Unattended Intentions among the shown Suggestions", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.8);
	await inCatalog(sisterExams, "For my sister's exams", 0.8, {
		publishedAt: daysAgo(10),
	});
	await inCatalog(friendHealth, "For my friend's health", 0.8, {
		publishedAt: daysAgo(10),
	});
	await inCatalog(neighbourMove, "For my neighbour's move", 0.8, {
		publishedAt: daysAgo(10),
	});
	await committedBy(friendHealth, 1);
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([brotherJob, sisterExams, friendHealth]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(unattendedOf(events)).toBe(1);
});

test("the Suggestions event counts Unattended Intentions shown as a fallback", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1, {
		publishedAt: daysAgo(2),
	});
	await inCatalog(sisterExams, "For my sister's exams", 0.1, {
		publishedAt: daysAgo(10),
	});
	await inCatalog(friendHealth, "For my friend's health", 0.1, {
		publishedAt: daysAgo(20),
	});
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(unattendedOf(events)).toBe(2);
});

test("the fallback only suggests Intentions in the Entry's Language", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1, {
		language: "en",
	});
	await inCatalog(sisterExamsInPortuguese, "Pela prova da minha irmã", 0.1, {
		language: "pt",
	});
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([], "pt"),
	});

	const events = await eventsOf(await send(app, "Alguém procurando trabalho"));

	expect(suggestionIdsOf(events)).toEqual([sisterExamsInPortuguese]);
});

test("when nothing fits, an English Entry falls back across both Languages, English Intentions first", async () => {
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
		0.1,
		{ publishedAt: daysAgo(20) },
	);
	await inCatalog(brotherJob, "For my brother's new job", 0.1);
	await committedBy(brotherJob, 2);
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toContainEqual({
		type: "suggestions",
		data: {
			match: "fallback",
			suggestions: [
				{ intentionId: brotherJob, text: "For my brother's new job" },
				{
					intentionId: motherHealth,
					text: "For my mother's health",
					original: "Pela saúde da minha mãe",
					translatedFrom: "pt",
				},
			],
			unattended: 1,
			signature: expect.any(String),
		},
	});
});

test("a Suggestion found through its Translation carries the original text, and the agent only sees the Translation", async () => {
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
	);
	const { agent, turns } = recordingTurns(
		[
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "health", language: "en" }],
			},
		],
		[
			{
				type: "present_suggestions",
				suggestions: [{ intentionId: motherHealth, whyNote: "About health" }],
			},
		],
	);
	const app = createTestApp({ embed: embedsQuery, agent });

	const events = await eventsOf(await send(app, "Someone who is sick"));

	expect(suggestionsOf(events)).toEqual([
		{
			intentionId: motherHealth,
			text: "For my mother's health",
			original: "Pela saúde da minha mãe",
			translatedFrom: "pt",
			whyNote: "About health",
		},
	]);
	expect(turns[1]?.steps[0]?.[0]?.outcome).toEqual({
		kind: "found",
		intentions: [
			expect.objectContaining({
				intentionId: motherHealth,
				text: "For my mother's health",
			}),
		],
	});
});

test("a Translation presented before an English Intention is still shown after it", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.5);
	await inCatalogTranslated(
		motherHealth,
		"Pela saúde da minha mãe",
		"For my mother's health",
	);
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([motherHealth, brotherJob]),
	});

	const events = await eventsOf(await send(app, "Someone who needs help"));

	expect(suggestionIdsOf(events)).toEqual([brotherJob, motherHealth]);
});

test("a Refinement goes on from a transcript holding a Suggestion found through its Translation", async () => {
	await inCatalogTranslated(
		brotherJob,
		"Pelo novo emprego do meu irmão",
		"For my brother's new job",
	);
	const { agent, turns } = recordingTurns(
		...presentsBrotherJob(),
		presentsNothing,
	);
	const app = createTestApp({ embed: embedsQuery, agent });
	const first = await searched(app, "Someone looking for work");

	const events = await eventsOf(
		await send(
			app,
			"More about family",
			{ cookie: first.cookie },
			{ transcript: { turns: [first.turn], signature: first.signature } },
		),
	);

	expect(events.at(-1)).toEqual({ type: "done", data: {} });
	expect(turns[2]?.transcript[0]?.suggestions).toEqual([
		expect.objectContaining({
			intentionId: brotherJob,
			text: "For my brother's new job",
		}),
	]);
});

test("a Catalog with no Intentions in the Entry's Language falls back to no Suggestions", async () => {
	await inCatalog(sisterExamsInPortuguese, "Pela prova da minha irmã", 0.9, {
		language: "pt",
	});
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toContainEqual({
		type: "suggestions",
		data: {
			match: "empty_catalog",
			suggestions: [],
			unattended: 0,
			signature: expect.any(String),
		},
	});
});

test("an agent that presents nothing without searching gets no fallback", async () => {
	await inCatalog(brotherJob, "For my brother's new job");
	const app = createTestApp({
		agent: scripted([{ type: "present_suggestions", suggestions: [] }]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toContainEqual({
		type: "suggestions",
		data: {
			match: "close",
			suggestions: [],
			unattended: 0,
			signature: expect.any(String),
		},
	});
});

test("an Intention suggested as a fallback can be committed to", async () => {
	await inCatalog(brotherJob, "For my brother's new job", 0.1);
	const cookie = `intercede_visitor=${visitor}`;
	const app = createTestApp({
		embed: embedsQuery,
		agent: searchesAndPresents([]),
	});
	await eventsOf(await send(app, "Someone looking for work", { cookie }));

	const response = await app.request("/api/commitments", {
		method: "POST",
		headers: { "content-type": "application/json", cookie },
		body: JSON.stringify({ intentionIds: [brotherJob] }),
	});

	expect(response.status).toBe(201);
});

test("each Suggestion shown is recorded for the Visitor", async () => {
	await inCatalog(brotherJob, "For my brother's new job");
	const app = createTestApp({
		embed: embedsQuery,
		agent: scripted(
			[
				{
					type: "find_intentions",
					calls: [{ id: "c1", query: "a new job", language: "en" }],
				},
			],
			[
				{
					type: "present_suggestions",
					suggestions: [
						{ intentionId: brotherJob, whyNote: "About work" },
						{
							intentionId: "7d1c0b9e-0000-4000-8000-000000000000",
							whyNote: "Made up",
						},
					],
				},
			],
		),
	});

	await eventsOf(
		await send(app, "Someone looking for work", {
			cookie: `intercede_visitor=${visitor}`,
		}),
	);

	const [{ now } = { now: new Date(0) }] = await testDatabase().execute<{
		now: Date;
	}>(sql`select now() as now`);
	expect(await testDatabase().select().from(suggestions)).toEqual([
		{
			visitorId: visitor,
			intentionId: brotherJob,
			suggestedAt: new Date(now),
		},
	]);
});

test("a first search issues an anonymous Visitor cookie", async () => {
	const app = createTestApp({
		agent: scripted([{ type: "present_suggestions", suggestions: [] }]),
	});

	const response = await send(app, "Someone looking for work");

	expect(response.headers.get("set-cookie") ?? "").toMatch(
		/^intercede_visitor=[0-9a-f-]{36};/,
	);
});

test.each([
	["empty once trimmed", "   "],
	["longer than 1000 characters", "a".repeat(1001)],
])("an Entry %s is refused before the agent runs", async (_, entry) => {
	const app = createTestApp();

	const response = await send(app, entry);

	expect(response.status).toBe(400);
});

test("analytics stay open until the stream has ended", async () => {
	const calls: string[] = [];
	const app = createTestApp({
		openAnalytics: () => ({
			captureException: () => {},
			captureLlmGeneration: () => {
				calls.push("captureLlmGeneration");
			},
			shutdown: async () => {
				calls.push("shutdown");
			},
		}),
		agent: async function* (_, analytics) {
			await Bun.sleep(5);
			analytics.captureLlmGeneration({
				model: "fake",
				inputTokens: 1,
				outputTokens: 1,
				latencyMs: 1,
				costUsd: 0,
			});
			yield { type: "present_suggestions", suggestions: [] };
		},
	});

	await eventsOf(await send(app, "Someone looking for work"));

	expect(calls).toEqual(["captureLlmGeneration", "shutdown"]);
});

test("an unexpected failure mid-stream is reported and ends the stream with an error", async () => {
	await testDatabase().execute(sql`drop table intercession.suggestions`);
	await inCatalog(brotherJob, "For my brother's new job");
	const exceptions: unknown[] = [];
	const app = createTestApp({
		openAnalytics: () => ({
			captureException: (error) => {
				exceptions.push(error);
			},
			captureLlmGeneration: () => {},
			shutdown: async () => {},
		}),
		embed: embedsQuery,
		agent: scripted(
			[
				{
					type: "find_intentions",
					calls: [{ id: "c1", query: "a new job", language: "en" }],
				},
			],
			[
				{
					type: "present_suggestions",
					suggestions: [{ intentionId: brotherJob, whyNote: "About work" }],
				},
			],
		),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
	expect(exceptions).toHaveLength(1);
});

test("an unavailable agent ends the stream with an error", async () => {
	const app = createTestApp({ agent: scripted([{ type: "unavailable" }]) });

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
});

test("an unavailable embedding ends the stream with an error", async () => {
	const app = createTestApp({
		embed: async () => ({
			ok: false,
			error: { kind: "embedding_unavailable" },
		}),
		agent: scripted([
			{
				type: "find_intentions",
				calls: [{ id: "c1", query: "a new job", language: "en" }],
			},
		]),
	});

	const events = await eventsOf(await send(app, "Someone looking for work"));

	expect(events).toEqual([
		{ type: "status", data: { status: "searching" } },
		{ type: "error", data: { reason: "internal" } },
	]);
});
