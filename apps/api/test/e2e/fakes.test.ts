import { expect, test } from "bun:test";
import { embeddingDimensions } from "../../src/intercession/application/embed";
import {
	clarifyingQuestion,
	markerPhrases,
	turnstileTokenPrefix,
} from "./contract";
import {
	embedByWords,
	moderateByPhrase,
	scriptedAgent,
	verifyFakeTurnstile,
} from "./fakes";

const analytics = {
	captureException: () => {},
	captureLlmGeneration: () => {},
	shutdown: async () => {},
};

const embeddingOf = async (text: string) => {
	const embedding = await embedByWords(text, analytics);
	if (!embedding.ok) throw new Error("the fake embedder never fails");
	return embedding.value;
};

const similarity = async (a: string, b: string) => {
	const other = await embeddingOf(b);
	return (await embeddingOf(a)).reduce(
		(sum, value, index) => sum + value * (other[index] ?? 0),
		0,
	);
};

test("the same text always gets the same embedding", async () => {
	const embedding = await embeddingOf("Waiting for surgery");

	expect(embedding).toHaveLength(embeddingDimensions);
	expect(await embeddingOf("waiting, for SURGERY!")).toEqual(embedding);
});

test("texts that share words are similar, and texts that share none are not", async () => {
	const intention = "My grandmother is in hospital waiting for surgery";

	expect(
		await similarity("Someone waiting for surgery", intention),
	).toBeGreaterThan(0.5);
	expect(await similarity("Someone looking for work", intention)).toBe(0);
});

test("a text without words can still be embedded", async () => {
	const embedding = await embeddingOf("…");

	expect(Math.hypot(...embedding)).toBe(1);
});

test("only a text with the marker phrase is rejected", async () => {
	expect(
		await moderateByPhrase(`Please ${markerPhrases.rejected}!`, analytics),
	).toEqual({ ok: true, value: { publishable: false, reasons: ["spam"] } });
	expect(await moderateByPhrase("For my mother", analytics)).toEqual({
		ok: true,
		value: { publishable: true, language: "en" },
	});
});

test("only tokens issued by the browser fake pass Turnstile", async () => {
	expect(await verifyFakeTurnstile(`${turnstileTokenPrefix}1`)).toBe(true);
	expect(await verifyFakeTurnstile("another-token")).toBe(false);
});

const firstEventOf = async (turn: Parameters<typeof scriptedAgent>[0]) => {
	for await (const event of scriptedAgent(turn, analytics)) return event;
};

const unclear = {
	transcript: [],
	entry: `I am ${markerPhrases.unclear}`,
	steps: [],
	mustPresent: false,
};

test("the agent asks about an unclear Entry once, then searches with the answer", async () => {
	expect(await firstEventOf(unclear)).toEqual({
		type: "ask_clarifying_question",
		question: clarifyingQuestion,
	});
	expect(
		await firstEventOf({
			...unclear,
			clarification: { question: clarifyingQuestion, answer: "My mother" },
		}),
	).toMatchObject({
		type: "find_intentions",
		calls: [{ query: "My mother", language: "en" }],
	});
});
