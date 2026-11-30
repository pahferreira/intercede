import { expect, test } from "bun:test";
import { rememberSubmitted, submittedRecently } from "./submit-gate";

const hours = (n: number) => n * 60 * 60 * 1000;
const now = Date.parse("2026-11-16T12:00:00Z");

test("a browser that never submitted has not submitted recently", () => {
	expect(submittedRecently(now)).toBe(false);
});

test("a submission is remembered for 24 hours", () => {
	rememberSubmitted(now);

	expect(submittedRecently(now + hours(23))).toBe(true);
	expect(submittedRecently(now + hours(24))).toBe(false);
});

test("an unreadable remembered value counts as no submission", () => {
	localStorage.setItem("intercede.submittedAt", "yesterday");

	expect(submittedRecently(now)).toBe(false);
});
