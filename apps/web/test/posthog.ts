export const pendingConsent = {
	opt_in_capturing: () => {},
	opt_out_capturing: () => {},
	reset: () => {},
	get_explicit_consent_status: () => "pending" as const,
};

export class FakePostHog {
	status: "granted" | "denied" | "pending" = "pending";
	events: { event: string; properties: Record<string, unknown> }[] = [];
	resets = 0;

	init() {}

	capture(event: string, properties: Record<string, unknown>) {
		this.events.push({ event, properties });
	}

	opt_in_capturing() {
		this.status = "granted";
	}

	opt_out_capturing() {
		this.status = "denied";
	}

	reset() {
		this.resets++;
	}

	get_explicit_consent_status() {
		return this.status;
	}
}
