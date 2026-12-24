import { defineConfig } from "@playwright/test";

const webBuild = "--outDir ../e2e/dist";

export default defineConfig({
	testDir: "journeys",
	workers: 1,
	retries: 0,
	forbidOnly: Boolean(process.env.CI),
	reporter: process.env.CI ? [["github"], ["list"]] : "list",
	use: {
		baseURL: process.env.WEB_URL,
		browserName: "chromium",
		locale: "en-US",
		trace: "retain-on-failure",
	},
	projects: [
		{ name: "mobile", use: { viewport: { width: 390, height: 844 } } },
		{ name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
	],
	webServer: [
		{
			name: "api",
			command: "bun ../api/test/e2e/server.ts",
			wait: { stdout: /listening on http:\/\/localhost:(?<api_port>\d+)\// },
			gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
		},
		{
			name: "web",
			cwd: "../web",
			command: `bun run build ${webBuild} --emptyOutDir && bun run preview ${webBuild} --port 0`,
			env: { POSTHOG_KEY: "", TURNSTILE_SITE_KEY: "e2e-site-key" },
			wait: { stdout: /(?<web_url>http:\/\/localhost:\d+)\// },
		},
	],
});
