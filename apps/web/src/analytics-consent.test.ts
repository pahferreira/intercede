import { afterAll, afterEach, beforeEach, expect, jest, test } from "bun:test";
import {
	answerConsent,
	initAnalytics,
	isConsentBannerVisible,
	reopenConsentBanner,
	subscribeToConsentBanner,
	track,
} from "./analytics";

type SentEvent = { event: string; properties: Record<string, unknown> };

const batches: { url: string; body: string }[] = [];

function decode(body: unknown) {
	if (typeof body === "string") {
		return body.startsWith("data=")
			? atob(decodeURIComponent(body.slice("data=".length)))
			: body;
	}
	const bytes = new Uint8Array(body as ArrayBuffer);
	return new TextDecoder().decode(
		bytes[0] === 0x1f ? Bun.gunzipSync(bytes) : bytes,
	);
}

const browser = { fetch: window.fetch, globalFetch: globalThis.fetch };
const postHogIngest = async (url: string, init?: RequestInit) => {
	batches.push({ url: String(url), body: decode(init?.body) });
	return new Response("{}", { status: 200 });
};
Object.assign(window, { fetch: postHogIngest });
Object.assign(globalThis, { fetch: postHogIngest });
await import("posthog-js/dist/exception-autocapture");
const { PostHog } = await import("posthog-js");
Object.assign(window, { fetch: browser.fetch });
Object.assign(globalThis, { fetch: browser.globalFetch });

let token = 0;

function visit(key = `phc_${++token}`) {
	const client = new PostHog();
	initAnalytics(key, client);
	return { key, client };
}

async function delivered(key: string) {
	await Promise.resolve();
	jest.advanceTimersByTime(5000);
	jest.useRealTimers();
	await Bun.sleep(20);
	jest.useFakeTimers();
	return batches
		.filter(({ url }) => url.startsWith("/ingest/e/"))
		.flatMap(({ body }) => {
			const parsed = JSON.parse(body) as {
				api_key: string;
				batch: SentEvent[];
			};
			return parsed.api_key === key ? parsed.batch : [];
		});
}

function storedKeys() {
	return { cookies: document.cookie, localStorage: Object.keys(localStorage) };
}

function throwOutsideReact() {
	window.dispatchEvent(
		new ErrorEvent("error", {
			error: new TypeError("boom"),
			message: "boom",
		}),
	);
}

beforeEach(() => {
	Object.defineProperty(navigator, "userAgent", {
		configurable: true,
		get: () =>
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
	});
	Object.defineProperty(navigator, "webdriver", {
		configurable: true,
		get: () => false,
	});
	jest.useFakeTimers();
});

afterEach(() => {
	// A fake timer still pending when real timers return stalls the timers of later test files.
	jest.advanceTimersByTime(5000);
	jest.useRealTimers();
	Reflect.deleteProperty(history, "pushState");
	Reflect.deleteProperty(history, "replaceState");
	history.replaceState({}, "", "/");
	for (const cookie of document.cookie.split("; ").filter(Boolean)) {
		const name = cookie.split("=")[0];
		// biome-ignore lint/suspicious/noDocumentCookie: happy-dom has no Cookie Store API to clear PostHog's cookie between tests
		document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
	}
});

afterAll(() => {
	Reflect.deleteProperty(navigator, "userAgent");
	Reflect.deleteProperty(navigator, "webdriver");
});

test("until the Visitor answers, page views, events and exceptions go out cookieless and nothing is stored", async () => {
	const { key } = visit();

	track("entry_sent", {});
	throwOutsideReact();
	const events = await delivered(key);

	expect(events.map(({ event }) => event).sort()).toEqual(
		["$exception", "$pageview", "entry_sent"].sort(),
	);
	for (const { properties } of events) {
		expect(properties).toMatchObject({
			distinct_id: "$posthog_cookieless",
			$cookieless_mode: true,
		});
	}
	expect(storedKeys()).toEqual({ cookies: "", localStorage: [] });
});

function persistent(events: SentEvent[]) {
	return events.filter(({ properties }) => !properties.$cookieless_mode);
}

test("after the Visitor allows, page views and events carry a persistent id kept on the device", async () => {
	const { key, client } = visit();
	await delivered(key);

	answerConsent("allowed");
	history.pushState({}, "", "/pray");
	track("entry_sent", {});
	const events = persistent(await delivered(key));

	const id = client.get_distinct_id();
	expect(id).not.toBe("$posthog_cookieless");
	expect(events.map(({ event }) => event).sort()).toEqual(
		["$pageview", "analytics_consent_answered", "entry_sent"].sort(),
	);
	expect(
		events.find(({ event }) => event === "analytics_consent_answered")
			?.properties,
	).toMatchObject({ choice: "allowed" });
	for (const { properties } of events) {
		expect(properties.distinct_id).toBe(id);
	}
	expect(decodeURIComponent(document.cookie)).toContain(id);
	expect(localStorage.getItem(`ph_${key}_posthog`)).toContain(id);
});

test("a Visitor who declines stays counted cookieless, keeps only PostHog's consent answer and is not asked again on the next visit", async () => {
	const { key } = visit();
	expect(isConsentBannerVisible()).toBe(true);

	answerConsent("declined");
	track("entry_sent", {});
	const events = await delivered(key);

	expect(isConsentBannerVisible()).toBe(false);
	expect(persistent(events)).toEqual([]);
	expect(
		events.find(({ event }) => event === "analytics_consent_answered")
			?.properties,
	).toMatchObject({ choice: "declined", distinct_id: "$posthog_cookieless" });
	expect(events.map(({ event }) => event)).toContain("entry_sent");
	expect(storedKeys()).toEqual({
		cookies: "",
		localStorage: [`__ph_opt_in_out_${key}`],
	});

	visit(key);

	expect(isConsentBannerVisible()).toBe(false);
});

test("a Visitor who allowed and then declines from Privacy choices loses the persistent id and PostHog's stored data", async () => {
	const { key, client } = visit();
	answerConsent("allowed");
	const allowedId = client.get_distinct_id();
	await delivered(key);
	batches.length = 0;

	reopenConsentBanner();
	expect(isConsentBannerVisible()).toBe(true);
	answerConsent("declined");
	history.pushState({}, "", "/pray");
	track("entry_sent", {});
	throwOutsideReact();
	const events = await delivered(key);

	expect(isConsentBannerVisible()).toBe(false);
	expect(events.map(({ event }) => event).sort()).toEqual(
		[
			"$exception",
			"$pageview",
			"analytics_consent_answered",
			"entry_sent",
		].sort(),
	);
	for (const { properties } of events) {
		expect(properties).toMatchObject({
			distinct_id: "$posthog_cookieless",
			$cookieless_mode: true,
		});
	}
	expect(JSON.stringify(events)).not.toContain(allowedId);
	expect(client.get_distinct_id()).not.toBe(allowedId);
	expect(
		events.find(({ event }) => event === "analytics_consent_answered")
			?.properties,
	).toMatchObject({ choice: "declined" });
	expect(storedKeys()).toEqual({
		cookies: "",
		localStorage: [`__ph_opt_in_out_${key}`],
	});
});

test("the banner's subscribers hear when Privacy choices reopens it and when the Visitor answers", () => {
	visit();
	const visibility: boolean[] = [];
	const unsubscribe = subscribeToConsentBanner(() => {
		visibility.push(isConsentBannerVisible());
	});

	answerConsent("allowed");
	reopenConsentBanner();
	answerConsent("declined");
	unsubscribe();
	reopenConsentBanner();

	expect(visibility).toEqual([false, true, false]);
});

test("without a PostHog key the Visitor is never asked", () => {
	initAnalytics(undefined, new PostHog());

	reopenConsentBanner();

	expect(isConsentBannerVisible()).toBe(false);
	expect(storedKeys()).toEqual({ cookies: "", localStorage: [] });
});
