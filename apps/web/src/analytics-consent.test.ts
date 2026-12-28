import { afterAll, afterEach, beforeEach, expect, jest, test } from "bun:test";
import { batches, forgetPostHog, PostHog } from "../test/posthog-js";
import { initAnalytics, track } from "./analytics";
import {
	answerConsent,
	isConsentBannerVisible,
	reopenConsentBanner,
	subscribeToConsentBanner,
} from "./consent";

type SentEvent = { event: string; properties: Record<string, unknown> };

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
	forgetPostHog();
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

function consentAnswer(events: SentEvent[]) {
	return events.find(({ event }) => event === "analytics_consent_answered")
		?.properties;
}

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
	expect(consentAnswer(events)).toMatchObject({ choice: "allowed" });
	for (const { properties } of events) {
		expect(properties.distinct_id).toBe(id);
	}
	expect(decodeURIComponent(document.cookie)).toContain(id);
	expect(storedKeys().localStorage).toEqual([`__ph_opt_in_out_${key}`]);
});

function allowedBeforeTheCookieOnlySetting(key: string) {
	const earlier = new PostHog();
	earlier.init(key, {
		api_host: "/ingest",
		opt_out_capturing_by_default: true,
		cookieless_mode: "on_reject",
		persistence: "localStorage+cookie",
	});
	earlier.opt_in_capturing({ captureEventName: false });
	expect(localStorage.getItem(`ph_${key}_posthog`)).not.toBe(null);
	return earlier.get_distinct_id();
}

function forgetCookies() {
	for (const cookie of document.cookie.split("; ").filter(Boolean)) {
		const name = cookie.split("=")[0];
		// biome-ignore lint/suspicious/noDocumentCookie: happy-dom has no Cookie Store API to drop PostHog's cookie
		document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
	}
}

test("a Visitor who allowed before analytics kept everything in a cookie keeps their id, is not asked again and loses the old stored data", async () => {
	const key = `phc_${++token}`;
	const allowedId = allowedBeforeTheCookieOnlySetting(key);
	await delivered(key);

	const { client } = visit(key);

	expect(isConsentBannerVisible()).toBe(false);
	expect(client.get_explicit_consent_status()).toBe("granted");
	expect(client.get_distinct_id()).toBe(allowedId);
	expect(decodeURIComponent(document.cookie)).toContain(allowedId);
	expect(storedKeys().localStorage).toEqual([`__ph_opt_in_out_${key}`]);
});

test("a Visitor who allowed before and whose cookie is gone keeps the id from the old stored data", async () => {
	const key = `phc_${++token}`;
	const allowedId = allowedBeforeTheCookieOnlySetting(key);
	await delivered(key);
	forgetCookies();

	const { client } = visit(key);
	await delivered(key);

	expect(client.get_distinct_id()).toBe(allowedId);
	expect(decodeURIComponent(document.cookie)).toContain(allowedId);
	expect(storedKeys().localStorage).toEqual([`__ph_opt_in_out_${key}`]);
});

test("when the browser refuses to read site storage, analytics still starts and the Visitor is asked", () => {
	const key = `phc_${++token}`;
	const storage = localStorage;
	const refusing = new Proxy(storage, {
		get(target, property) {
			if (property === "getItem") {
				return (name: string) => {
					if (name === `ph_${key}_posthog`) {
						throw new DOMException(
							"The operation is insecure.",
							"SecurityError",
						);
					}
					return target.getItem(name);
				};
			}
			const value = Reflect.get(target, property, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: refusing,
	});

	try {
		expect(() => visit(key)).not.toThrow();
		expect(isConsentBannerVisible()).toBe(true);
	} finally {
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: storage,
		});
	}
});

test("a Visitor who allowed before and then declines loses the old stored data and is counted cookieless", async () => {
	const key = `phc_${++token}`;
	const allowedId = allowedBeforeTheCookieOnlySetting(key);
	await delivered(key);
	batches.length = 0;

	visit(key);
	reopenConsentBanner();
	answerConsent("declined");
	track("entry_sent", {});
	const events = await delivered(key);

	expect(events.map(({ event }) => event)).toContain("entry_sent");
	for (const { properties } of events) {
		expect(properties).toMatchObject({
			distinct_id: "$posthog_cookieless",
			$cookieless_mode: true,
		});
	}
	expect(JSON.stringify(events)).not.toContain(allowedId);
	expect(storedKeys()).toEqual({
		cookies: "",
		localStorage: [`__ph_opt_in_out_${key}`],
	});
});

test("after the Visitor allows, exceptions carry the persistent id", async () => {
	const { key, client } = visit();
	await delivered(key);

	answerConsent("allowed");
	throwOutsideReact();
	const events = persistent(await delivered(key));

	const exceptions = events.filter(({ event }) => event === "$exception");
	expect(exceptions).toHaveLength(1);
	expect(exceptions[0]?.properties.distinct_id).toBe(client.get_distinct_id());
});

test.each(["allowed", "declined"] as const)(
	"answering %s again from Privacy choices just closes the banner",
	async (choice) => {
		const { key, client } = visit();
		answerConsent(choice);
		const id = client.get_distinct_id();
		await delivered(key);
		batches.length = 0;

		reopenConsentBanner();
		answerConsent(choice);
		const events = await delivered(key);

		expect(isConsentBannerVisible()).toBe(false);
		expect(events.map(({ event }) => event)).not.toContain(
			"analytics_consent_answered",
		);
		expect(client.get_distinct_id()).toBe(id);
	},
);

test("a Visitor who declines stays counted cookieless, keeps only PostHog's consent answer and is not asked again on the next visit", async () => {
	const { key } = visit();
	expect(isConsentBannerVisible()).toBe(true);

	answerConsent("declined");
	track("entry_sent", {});
	const events = await delivered(key);

	expect(isConsentBannerVisible()).toBe(false);
	expect(persistent(events)).toEqual([]);
	expect(consentAnswer(events)).toMatchObject({
		choice: "declined",
		distinct_id: "$posthog_cookieless",
	});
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
	expect(consentAnswer(events)).toMatchObject({ choice: "declined" });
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
