import { afterEach, expect, jest, test } from "bun:test";
import { act, screen } from "@testing-library/react";
import { renderAt } from "../../../test/render";

const preferMotion = (preference: "reduce" | "no-preference") => {
	Reflect.get(window, "happyDOM").settings.device.prefersReducedMotion =
		preference;
};

const gatheringLayer = async () => {
	const band = await screen.findByRole("region", {
		name: "Who needs prayer most",
	});
	const layer = band.querySelector("[aria-hidden='true']");
	if (!layer) throw new Error("the Most Needed band has no hidden animation");
	return layer;
};

const afterSeconds = (seconds: number) => {
	act(() => {
		jest.advanceTimersByTime(seconds * 1000);
	});
};

afterEach(() => {
	jest.useRealTimers();
	preferMotion("no-preference");
});

test("the gathering adds nothing for assistive technology", async () => {
	await renderAt("/", "en");

	const layer = await gatheringLayer();

	expect(layer.children.length).toBeGreaterThan(20);
	expect(layer.textContent).toBe("");
	expect(
		layer.querySelectorAll("a, button, input, [tabindex], h1, h2, h3, img"),
	).toHaveLength(0);
});

test("a candle goes out to another once the page has settled", async () => {
	jest.useFakeTimers();
	await renderAt("/", "en");
	const layer = await gatheringLayer();
	const still = layer.innerHTML;

	afterSeconds(2);

	expect(layer.innerHTML).not.toBe(still);
});

test("for visitors who prefer reduced motion the gathering stays still", async () => {
	preferMotion("reduce");
	jest.useFakeTimers();
	await renderAt("/", "en");
	const layer = await gatheringLayer();
	const still = layer.innerHTML;

	afterSeconds(30);

	expect(layer.innerHTML).toBe(still);
});
