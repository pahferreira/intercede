import { markerPhrases } from "@intercede/api/testing/e2e";
import { expect, test } from "../support/test";

const letters = "abcdefghijklmnopqrstuvwxyz";

const uniqueName = () => {
	const picks = crypto.getRandomValues(new Uint8Array(10));
	const name = Array.from(picks, (pick) => letters[pick % letters.length]);
	return name.join("").replace(/^./, (first) => first.toUpperCase());
};

test("a Requester publishes an Intention and sees an Intercessor commit to it", async ({
	page: requester,
	openVisitor,
}) => {
	const name = uniqueName();
	const intention = `${name} begins chemotherapy next Monday and hopes treatment brings healing quickly`;
	const textBox = requester.getByRole("textbox", {
		name: "Share your intention",
	});
	const submit = requester.getByRole("button", { name: "Submit", exact: true });
	let followUpLink = "";

	await test.step("submits a rejected text and sees the hint with the text kept", async () => {
		const rejected = `${intention}, ${markerPhrases.rejected}`;
		await requester.goto("/request-intention");
		await textBox.fill(rejected);
		await submit.click();
		await expect(
			requester.getByText("Leave out links, ads and repeated text."),
		).toBeVisible();
		await expect(textBox).toHaveValue(`${rejected} temporary failure`);
	});

	await test.step("edits the text and publishes the Intention", async () => {
		await textBox.fill(intention);
		await submit.click();
		await expect(
			requester.getByRole("region", { name: "Published" }),
		).toBeVisible();
	});

	await test.step("copies the follow-up link", async () => {
		await requester
			.context()
			.grantPermissions(["clipboard-read", "clipboard-write"]);
		await requester.getByRole("button", { name: "Copy link" }).click();
		await expect(
			requester.getByRole("button", { name: "Copied" }),
		).toBeVisible();
		followUpLink = await requester.evaluate(() =>
			navigator.clipboard.readText(),
		);
		expect(new URL(followUpLink).pathname).toMatch(/^\/intention\//);
	});

	const intercessor = await openVisitor();

	await test.step("an Intercessor finds the Intention among the Suggestions", async () => {
		await intercessor.goto("/pray");
		await intercessor
			.getByRole("textbox", { name: "What would you like to pray for today?" })
			.fill(`For ${name}`);
		await intercessor
			.getByRole("button", { name: "Start", exact: true })
			.click();
		await expect(
			intercessor
				.getByRole("list", { name: "Suggestions" })
				.getByText(intention, { exact: true }),
		).toBeVisible();
	});

	await test.step("the Intercessor commits and sees the Intention confirmed", async () => {
		await intercessor
			.getByRole("listitem")
			.filter({ hasText: intention })
			.getByRole("checkbox", { name: "Commit to pray for this intention" })
			.check();
		await intercessor.getByRole("button", { name: "I commit!" }).click();
		await expect(
			intercessor
				.getByRole("list", { name: "Committed intentions" })
				.getByText(intention, { exact: true }),
		).toBeVisible();
	});

	await test.step("the Requester opens the follow-up link and sees 1 person committed", async () => {
		await requester.goto(followUpLink);
		await expect(requester.getByText(intention, { exact: true })).toBeVisible();
		await expect(
			requester.getByText("1 person committed to pray for this"),
		).toBeVisible();
	});
});
