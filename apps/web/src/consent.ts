import {
	analyticsClient,
	type ConsentChoice,
	type ConsentStatus,
	track,
} from "./analytics";

const statusAfter: Record<ConsentChoice, ConsentStatus> = {
	allowed: "granted",
	declined: "denied",
};

let reopened = false;

const listeners = new Set<() => void>();

function setReopened(value: boolean) {
	reopened = value;
	for (const listener of listeners) {
		listener();
	}
}

export function hasConsentChoices() {
	return analyticsClient() !== undefined;
}

export function isConsentBannerVisible() {
	const posthog = analyticsClient();
	if (!posthog) {
		return false;
	}
	return reopened || posthog.get_explicit_consent_status() === "pending";
}

export function subscribeToConsentBanner(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function reopenConsentBanner() {
	if (analyticsClient()) {
		setReopened(true);
	}
}

export function answerConsent(choice: ConsentChoice) {
	const posthog = analyticsClient();
	if (!posthog) {
		return;
	}
	const status = posthog.get_explicit_consent_status();
	if (status !== statusAfter[choice]) {
		if (choice === "allowed") {
			posthog.opt_in_capturing({ captureEventName: false });
		} else {
			if (status === "granted") {
				posthog.reset();
			}
			posthog.opt_out_capturing();
		}
		track("analytics_consent_answered", { choice });
	}
	setReopened(false);
}
