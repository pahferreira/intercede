import {
	clarifyingQuestion,
	markerPhrases,
	seededIntentions,
} from "@intercede/api/testing/e2e";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/test";

const answerBox = "Tell me more…";
const refinementBox = "Tell me more, or refine your search…";

const composer = (page: Page, name: string) => {
	return page.getByRole("textbox", { name, exact: true });
};

const send = async (page: Page, box: string, text: string) => {
	await composer(page, box).fill(text);
	await page.getByRole("button", { name: "Send", exact: true }).click();
	await expect(page.getByText(text, { exact: true })).toBeVisible();
};

const expectSuggestions = async (page: Page, turn: number, text: string) => {
	const lists = page.getByRole("list", { name: "Suggestions" });
	await expect(lists).toHaveCount(turn);
	await expect(lists.last().getByRole("listitem")).toHaveCount(1);
	await expect(lists.last().getByText(text, { exact: true })).toBeVisible();
};

test("an Intercessor answers a Clarifying Question, refines twice and starts over", async ({
	page,
}) => {
	const entryBox = page.getByRole("textbox", {
		name: "What would you like to pray for today?",
	});
	const newSearch = page.getByRole("button", { name: "New search" });

	await test.step("sends a vague Entry and gets a Clarifying Question", async () => {
		await page.goto("/pray");
		await entryBox.fill(`Something weighs on me, ${markerPhrases.unclear}`);
		await page.getByRole("button", { name: "Start", exact: true }).click();
		await expect(page.getByText(clarifyingQuestion)).toBeVisible();
	});

	await test.step("answers the Clarifying Question and gets Suggestions", async () => {
		await send(page, answerBox, "Someone waiting for surgery");
		await expectSuggestions(page, 1, seededIntentions.surgery);
	});

	await test.step("sends a first Refinement and gets new Suggestions", async () => {
		await send(page, refinementBox, "Now someone who lost their work");
		await expectSuggestions(page, 2, seededIntentions.unemployment);
	});

	await test.step("sends a second Refinement and gets new Suggestions", async () => {
		await send(page, refinementBox, "And students preparing for exams");
		await expectSuggestions(page, 3, seededIntentions.exams);
	});

	await test.step("sees New search instead of the composer", async () => {
		await expect(newSearch).toBeVisible();
		await expect(page.getByRole("textbox")).toHaveCount(0);
	});

	await test.step("starts a New search and returns to an empty Entry screen", async () => {
		await newSearch.click();
		await expect(entryBox).toHaveValue("");
		await expect(page.getByRole("list", { name: "Suggestions" })).toHaveCount(
			0,
		);
	});
});
