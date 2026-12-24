import { turnstileTokenPrefix } from "@intercede/api/testing/e2e";
import {
	type BrowserContext,
	test as base,
	expect,
	type Page,
} from "@playwright/test";
import { fakeTurnstileScript, turnstileScriptUrl } from "./turnstile";

export { expect };

type StackFixtures = {
	keepLocal: (context: BrowserContext) => Promise<void>;
	onlyLocalRequests: undefined;
	openVisitor: () => Promise<Page>;
};

export const test = base.extend<StackFixtures>({
	keepLocal: async ({ baseURL }, use) => {
		if (!baseURL) throw new Error("the web server did not report its URL");
		const { origin } = new URL(baseURL);
		const outside: string[] = [];
		await use(async (context) => {
			await context.route(
				(url) => url.origin !== origin || url.pathname.startsWith("/ingest"),
				(route) => {
					outside.push(route.request().url());
					return route.abort();
				},
			);
			await context.route(turnstileScriptUrl, (route) =>
				route.fulfill({
					contentType: "text/javascript",
					body: fakeTurnstileScript(turnstileTokenPrefix),
				}),
			);
		});
		expect(outside).toEqual([]);
	},
	onlyLocalRequests: [
		async ({ context, keepLocal }, use) => {
			await keepLocal(context);
			await use(undefined);
		},
		{ auto: true },
	],
	openVisitor: async ({ browser, keepLocal }, use) => {
		const contexts: BrowserContext[] = [];
		await use(async () => {
			const context = await browser.newContext();
			contexts.push(context);
			await keepLocal(context);
			return context.newPage();
		});
		await Promise.all(contexts.map((context) => context.close()));
	},
});
