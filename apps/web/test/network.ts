import { fireEvent } from "@testing-library/react";

export function goOffline() {
	Object.defineProperty(navigator, "onLine", {
		configurable: true,
		get: () => false,
	});
	fireEvent(window, new Event("offline"));
}

export function goOnline() {
	Reflect.deleteProperty(navigator, "onLine");
	fireEvent(window, new Event("online"));
}
