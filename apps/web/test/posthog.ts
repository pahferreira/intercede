import type { PostHogConfig } from "posthog-js";
import type { ConsentStatus } from "../src/analytics";

export class FakePostHog {
	status: ConsentStatus = "pending";
	inits: { key: string; config: Partial<PostHogConfig> }[] = [];
	events: { event: string; properties: Record<string, unknown> }[] = [];

	init(key: string, config: Partial<PostHogConfig>) {
		this.inits.push({ key, config });
	}

	capture(event: string, properties: Record<string, unknown>) {
		this.events.push({ event, properties });
	}

	opt_in_capturing() {
		this.status = "granted";
	}

	opt_out_capturing() {
		this.status = "denied";
	}

	reset() {}

	get_explicit_consent_status() {
		return this.status;
	}

	get_distinct_id() {
		return "fake-distinct-id";
	}
}
