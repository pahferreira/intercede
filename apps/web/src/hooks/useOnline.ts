import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
	window.addEventListener("online", onChange);
	window.addEventListener("offline", onChange);
	return () => {
		window.removeEventListener("online", onChange);
		window.removeEventListener("offline", onChange);
	};
};

const isOnline = () => navigator.onLine;

export function useOnline() {
	return useSyncExternalStore(subscribe, isOnline, () => true);
}
