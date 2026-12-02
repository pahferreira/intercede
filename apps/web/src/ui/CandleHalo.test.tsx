import { expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import { renderAt } from "../../test/render";

test("the motivation halo adds nothing for assistive technology", async () => {
	await renderAt("/", "en");

	const motivation = await screen.findByRole("region", {
		name: "Our motivation",
	});
	const halo = motivation.querySelector(":scope > div > [aria-hidden='true']");

	expect(halo).not.toBeNull();
	expect(halo?.textContent).toBe("");
	expect(
		halo?.querySelectorAll("a, button, input, [tabindex], h1, h2, h3, img"),
	).toHaveLength(0);
	expect(motivation.querySelector("h2")?.textContent).toBe("Our motivation");
});
