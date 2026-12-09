import { useSyncExternalStore } from "react";
import { isConsentBannerVisible, subscribeToConsentBanner } from "./consent";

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

export function useConsentBanner() {
	const visible = useSyncExternalStore(
		subscribeToConsentBanner,
		isConsentBannerVisible,
		() => false,
	);
	return { visible, measure };
}
