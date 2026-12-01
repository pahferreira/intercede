import { afterEach, beforeEach, expect, test } from "bun:test";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderAt } from "../../test/render";
import { initAnalytics } from "../analytics";
import { rememberSubmitted } from "../submit-gate";

const copy = {
	en: {
		tagline: "One candle lights another.",
		description:
			"Where faith is shared and intentions are answered. A place to entrust your most personal requests, and to make a difference in the intentions of people you have never met.",
		request: "Share your intention",
		pray: "Pray for an intention",
		submitHeading: "Submit your prayer request",
		entry: "What would you like to pray for today?",
	},
	"pt-BR": {
		tagline: "Uma vela acende a outra.",
		description:
			"Onde a fé é compartilhada e as intenções são alcançadas. Um lugar para confiar seus pedidos mais íntimos e fazer a diferença nas intenções de quem você nunca conheceu.",
		request: "Compartilhar sua intenção",
		pray: "Rezar por uma intenção",
		submitHeading: "Envie seu pedido de oração",
		entry: "Pelo que você quer interceder hoje?",
	},
} as const;

const locales = ["en", "pt-BR"] as const;

let events: { event: string; properties: unknown }[] = [];
const posthog = {
	init: () => {},
	capture: (event: string, properties: unknown) => {
		events.push({ event, properties });
	},
};

beforeEach(() => {
	events = [];
	initAnalytics("phc_test", posthog);
});

afterEach(() => {
	initAnalytics(undefined, posthog);
});

test("viewing / is counted once as home_viewed with no properties", async () => {
	await renderAt("/", "en");

	expect(
		await screen.findByRole("heading", { level: 1, name: "Intercede" }),
	).toBeDefined();
	expect(events).toEqual([{ event: "home_viewed", properties: {} }]);
});

test("opening the submit form from / counts the landing and the form separately", async () => {
	await renderAt("/", "en");

	fireEvent.click(await screen.findByRole("link", { name: copy.en.request }));

	expect(
		await screen.findByRole("heading", { name: copy.en.submitHeading }),
	).toBeDefined();
	expect(events.map(({ event }) => event)).toEqual([
		"home_viewed",
		"submit_viewed",
	]);
});

test.each(locales)(
	"in %s, / shows the home hero with both doors",
	async (locale) => {
		await renderAt("/", locale);

		expect(
			await screen.findByRole("heading", { level: 1, name: "Intercede" }),
		).toBeDefined();
		expect(screen.getByText(copy[locale].tagline)).toBeDefined();
		expect(
			screen.getByText(
				(_, element) => element?.textContent === copy[locale].description,
				{ selector: "p" },
			),
		).toBeDefined();
		expect(
			screen.getByRole("link", { name: copy[locale].request }),
		).toBeDefined();
		expect(screen.getByRole("link", { name: copy[locale].pray })).toBeDefined();
	},
);

test.each(locales)(
	"in %s, / still shows the home hero right after a submission",
	async (locale) => {
		rememberSubmitted();
		localStorage.setItem("intercede.submittedOrSkippedAt", String(Date.now()));

		await renderAt("/", locale);

		expect(
			await screen.findByRole("link", { name: copy[locale].request }),
		).toBeDefined();
		expect(screen.queryByRole("textbox")).toBeNull();
	},
);

test.each(locales)(
	"in %s, Share your intention opens the submit form",
	async (locale) => {
		const { history } = await renderAt("/", locale);

		fireEvent.click(
			await screen.findByRole("link", { name: copy[locale].request }),
		);

		expect(
			await screen.findByRole("heading", { name: copy[locale].submitHeading }),
		).toBeDefined();
		expect(history.location.pathname).toBe("/request-intention");
	},
);

test.each(locales)(
	"in %s, Pray for an intention opens /pray",
	async (locale) => {
		const { history } = await renderAt("/", locale);

		fireEvent.click(
			await screen.findByRole("link", { name: copy[locale].pray }),
		);

		expect(
			await screen.findByRole("textbox", { name: copy[locale].entry }),
		).toBeDefined();
		expect(history.location.pathname).toBe("/pray");
	},
);

test.each(["/request-intention", "/pray", "/"])(
	"the Intercede logo on %s opens the home page",
	async (path) => {
		const { history } = await renderAt(path, "en");
		const header = await screen.findByRole("banner");

		fireEvent.click(within(header).getByRole("link", { name: "Intercede" }));

		expect(
			await screen.findByRole("link", { name: copy.en.request }),
		).toBeDefined();
		expect(history.location.pathname).toBe("/");
	},
);
