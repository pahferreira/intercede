import type { CaptureResult, PostHogConfig } from "posthog-js";

const rejectionReasons = [
	"spam",
	"abuse",
	"personal_data",
	"off_topic",
] as const;

const consentChoices = ["allowed", "declined"] as const;

export type ConsentChoice = (typeof consentChoices)[number];

const events = {
	home_viewed: {},
	home_door_clicked: {
		door: ["request", "pray"],
		position: ["hero", "section", "closing"],
	},
	submit_viewed: {},
	prayer_request_submitted: {},
	prayer_request_rejected: { reason: rejectionReasons },
	entry_sent: {},
	clarifying_question_shown: {},
	refinement_sent: { n: "count" },
	suggestions_shown: { count: "count", fallback: "flag" },
	commit_clicked: { count: "count" },
	followup_link_copied: {},
	followup_viewed: {},
	analytics_consent_answered: { choice: consentChoices },
} as const;

type Events = typeof events;

type EventName = keyof Events;

type PropValue<Kind> = Kind extends "count"
	? number
	: Kind extends "flag"
		? boolean
		: Kind extends readonly (infer Value)[]
			? Value
			: never;

export type EventProps<E extends EventName> = {
	[Key in keyof Events[E]]: PropValue<Events[E][Key]>;
};

type PropKind = "count" | "flag" | readonly string[];

type PostHogClient = {
	init: (key: string, config: Partial<PostHogConfig>) => unknown;
	capture: (event: string, properties: Record<string, unknown>) => unknown;
	opt_in_capturing: (options: { captureEventName: false }) => unknown;
	opt_out_capturing: () => unknown;
	reset: () => unknown;
	get_explicit_consent_status: () => "granted" | "denied" | "pending";
};

const followUpPath = /\/intention\/[^/?#\s"]+/g;

function redactIntentionCodes<T>(value: T): T {
	if (typeof value === "string") {
		return value.replace(followUpPath, "/intention/:code") as T;
	}
	if (Array.isArray(value)) {
		return value.map(redactIntentionCodes) as T;
	}
	if (value && Object.getPrototypeOf(value) === Object.prototype) {
		return Object.fromEntries(
			Object.entries(value).map(([key, nested]) => [
				key,
				redactIntentionCodes(nested),
			]),
		) as T;
	}
	return value;
}

function withoutExceptionMessages(
	result: CaptureResult | null,
): CaptureResult | null {
	if (result?.event !== "$exception") {
		return result;
	}
	const { $exception_message, $exception_list, ...properties } =
		result.properties;
	return {
		...result,
		properties: {
			...properties,
			$exception_list: Array.isArray($exception_list)
				? $exception_list.map((exception) => ({
						...exception,
						value: "[redacted]",
					}))
				: $exception_list,
		},
	};
}

const config: Partial<PostHogConfig> = {
	api_host: "/ingest",
	opt_out_capturing_by_default: true,
	cookieless_mode: "on_reject",
	capture_exceptions: true,
	disable_session_recording: true,
	autocapture: false,
	rageclick: false,
	capture_dead_clicks: false,
	capture_heatmaps: false,
	capture_pageview: "history_change",
	capture_pageleave: true,
	before_send: (result: CaptureResult | null) =>
		redactIntentionCodes(withoutExceptionMessages(result)),
};

let posthog: PostHogClient | undefined;

let reopened = false;

const bannerListeners = new Set<() => void>();

function isAllowed(kind: PropKind, value: unknown) {
	if (kind === "count") {
		return Number.isInteger(value) && (value as number) >= 0;
	}
	if (kind === "flag") {
		return typeof value === "boolean";
	}
	return kind.some((allowed) => allowed === value);
}

function allowlisted(event: EventName, props: Record<string, unknown>) {
	const kinds: Record<string, PropKind> = events[event];
	return Object.fromEntries(
		Object.entries(kinds)
			.filter(([key, kind]) => isAllowed(kind, props[key]))
			.map(([key]) => [key, props[key]]),
	);
}

export function initAnalytics(key: string | undefined, client: PostHogClient) {
	if (!key) {
		posthog = undefined;
		return;
	}
	client.init(key, config);
	posthog = client;
}

export function track<E extends EventName>(event: E, props: EventProps<E>) {
	posthog?.capture(event, allowlisted(event, props));
}

export function hasConsentChoices() {
	return posthog !== undefined;
}

export function isConsentBannerVisible() {
	if (!posthog) {
		return false;
	}
	return reopened || posthog.get_explicit_consent_status() === "pending";
}

export function subscribeToConsentBanner(listener: () => void) {
	bannerListeners.add(listener);
	return () => {
		bannerListeners.delete(listener);
	};
}

function setReopened(value: boolean) {
	reopened = value;
	for (const listener of bannerListeners) {
		listener();
	}
}

export function reopenConsentBanner() {
	if (posthog) {
		setReopened(true);
	}
}

export function answerConsent(choice: ConsentChoice) {
	if (!posthog) {
		return;
	}
	if (choice === "allowed") {
		posthog.opt_in_capturing({ captureEventName: false });
	} else {
		if (posthog.get_explicit_consent_status() === "granted") {
			posthog.reset();
		}
		posthog.opt_out_capturing();
	}
	setReopened(false);
	track("analytics_consent_answered", { choice });
}
