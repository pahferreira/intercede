import { expect, test } from "bun:test";
import { score } from "./score";

test("a reason flagged on exactly the texts labelled with it scores full precision and recall", () => {
	const scores = score([
		{
			labelled: ["spam"],
			flagged: ["spam"],
		},
		{
			labelled: [],
			flagged: [],
		},
	]);

	expect(scores.spam).toEqual({ precision: 1, recall: 1 });
});

test("a reason that misses labelled texts and flags allowed ones loses recall and precision", () => {
	const scores = score([
		{
			labelled: ["abuse"],
			flagged: ["abuse"],
		},
		{
			labelled: ["abuse"],
			flagged: [],
		},
		{
			labelled: [],
			flagged: ["abuse"],
		},
		{
			labelled: ["spam"],
			flagged: ["spam", "abuse"],
		},
	]);

	expect(scores.abuse.precision).toBeCloseTo(1 / 3);
	expect(scores.abuse.recall).toBe(0.5);
});

test("a reason never flagged has no precision and a reason never labelled has no recall", () => {
	const scores = score([
		{
			labelled: ["personal_data"],
			flagged: ["off_topic"],
		},
	]);

	expect(scores.personal_data).toEqual({ precision: null, recall: 0 });
	expect(scores.off_topic).toEqual({ precision: 0, recall: null });
});
