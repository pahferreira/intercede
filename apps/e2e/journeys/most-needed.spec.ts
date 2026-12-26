import type { Page } from "@playwright/test";
import { expect, test } from "../support/test";

const openMostNeeded = async (page: Page) => {
	await page.goto("/");
	await page.getByRole("link", { name: "See who needs prayer most" }).click();
	await expect(
		page.getByRole("heading", { name: "Who needs prayer most", level: 1 }),
	).toBeVisible();
};

test("an Intercessor commits to an Intention from the Most Needed without writing an Entry", async ({
	page,
}) => {
	const mostNeeded = page.getByRole("list", {
		name: "Intentions that need prayer most",
	});
	let intention = "";

	await test.step("opens the Most Needed from the home page and sees Intentions without writing an Entry", async () => {
		await openMostNeeded(page);
		await expect(mostNeeded.getByRole("listitem").first()).toBeVisible();
		await expect(page.getByRole("textbox")).toHaveCount(0);
		intention =
			(await mostNeeded
				.getByRole("listitem")
				.first()
				.getByRole("paragraph")
				.first()
				.textContent()) ?? "";
		expect(intention).not.toBe("");
	});

	await test.step("commits to an Intention and sees it confirmed", async () => {
		await mostNeeded
			.getByRole("listitem")
			.filter({ hasText: intention })
			.getByRole("checkbox", { name: "Commit to pray for this intention" })
			.check();
		await page.getByRole("button", { name: "I commit!" }).click();
		await expect(page).toHaveURL(/\/pray\/committed$/);
		await expect(
			page
				.getByRole("list", { name: "Committed intentions" })
				.getByText(intention, { exact: true }),
		).toBeVisible();
	});

	await test.step("opens the Most Needed again and no longer sees that Intention", async () => {
		await openMostNeeded(page);
		await expect(mostNeeded.getByRole("listitem").first()).toBeVisible();
		await expect(page.getByText(intention, { exact: true })).toHaveCount(0);
	});
});
