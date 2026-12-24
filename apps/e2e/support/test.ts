import { turnstileTokenPrefix } from "@intercede/api/testing/e2e";
import { test as base, expect } from "@playwright/test";
import { fakeTurnstileScript, turnstileScriptUrl } from "./turnstile";

export { expect };

type StackFixtures = { onlyLocalRequests: undefined };

export const test = base.extend<StackFixtures>({
	onlyLocalRequests: [
		async ({ context, baseURL }, use) => {
			if (!baseURL) throw new Error("the web server did not report its URL");
			const { origin } = new URL(baseURL);
			const outside: string[] = [];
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
			await use(undefined);
			expect(outside).toEqual([]);
		},
		{ auto: true },
	],
});
