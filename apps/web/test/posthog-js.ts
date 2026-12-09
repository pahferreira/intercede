export const batches: { url: string; body: string }[] = [];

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
const posthogJs = await import("posthog-js");
Object.assign(window, { fetch: browser.fetch });
Object.assign(globalThis, { fetch: browser.globalFetch });

export const { PostHog } = posthogJs;

export function forgetPostHog() {
	Reflect.deleteProperty(history, "pushState");
	Reflect.deleteProperty(history, "replaceState");
	history.replaceState({}, "", "/");
	for (const cookie of document.cookie.split("; ").filter(Boolean)) {
		const name = cookie.split("=")[0];
		// biome-ignore lint/suspicious/noDocumentCookie: happy-dom has no Cookie Store API to clear PostHog's cookie between tests
		document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
	}
}
