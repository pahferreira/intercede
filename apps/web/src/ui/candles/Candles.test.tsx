import { afterEach, expect, jest, test } from "bun:test";
import { act, screen } from "@testing-library/react";
import { renderAt } from "../../../test/render";

const preferMotion = (preference: "reduce" | "no-preference") => {
	Reflect.get(window, "happyDOM").settings.device.prefersReducedMotion =
		preference;
};

const candleLayer = async () => {
	const mission = await screen.findByRole("region", { name: "Our mission" });
	const layer = mission.querySelector(":scope > div > [aria-hidden='true']");
	if (!layer) throw new Error("the mission band has no hidden candle layer");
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

test("the candles add nothing for assistive technology", async () => {
	await renderAt("/", "en");

	const layer = await candleLayer();

	expect(layer.children.length).toBeGreaterThan(10);
	expect(layer.textContent).toBe("");
	expect(
		layer.querySelectorAll("a, button, input, [tabindex], h1, h2, h3, img"),
	).toHaveLength(0);
	expect(
		screen.getAllByRole("heading").map((heading) => heading.textContent),
	).toEqual([
		"Intercede",
		"Our motivation",
		"Our mission",
		"Need prayer?",
		"Want to pray for someone?",
		"Who needs prayer most",
		"Why you can trust it",
	]);
});

test("one candle lights another once the page has settled", async () => {
	jest.useFakeTimers();
	await renderAt("/", "en");
	const layer = await candleLayer();
	const still = layer.innerHTML;

	afterSeconds(1);

	expect(layer.innerHTML).not.toBe(still);
});

test("for visitors who prefer reduced motion the candles stay still", async () => {
	preferMotion("reduce");
	jest.useFakeTimers();
	await renderAt("/", "en");
	const layer = await candleLayer();
	const still = layer.innerHTML;

	afterSeconds(30);

	expect(layer.innerHTML).toBe(still);
});
