import { useSyncExternalStore } from "react";
import {
	answerConsent,
	type ConsentChoice,
	isConsentBannerVisible,
	subscribeToConsentBanner,
} from "../analytics";

export const privacyChoicesId = "privacy-choices";

const barHeight = "--consent-bar";

function measure(bar: HTMLElement | null) {
	if (!bar) {
		return;
	}
	const root = document.documentElement.style;
	const observer = new ResizeObserver(() => {
		root.setProperty(barHeight, `${bar.offsetHeight}px`);
	});
	observer.observe(bar);
	return () => {
		observer.disconnect();
		root.removeProperty(barHeight);
	};
}

function answer(choice: ConsentChoice) {
	answerConsent(choice);
	document.getElementById(privacyChoicesId)?.focus();
}

export function useConsentBanner() {
	const visible = useSyncExternalStore(
		subscribeToConsentBanner,
		isConsentBannerVisible,
		() => false,
	);
	return { visible, measure, answer };
}
