import { useEffect, useState, useSyncExternalStore } from "react";
import {
	advance,
	type CandleField,
	candlesOf,
	createField,
	fieldLayouts,
	firstDelay,
} from "./candle-field";

const useMediaQuery = (query: string) => {
	return useSyncExternalStore(
		(onChange) => {
			const list = window.matchMedia(query);
			list.addEventListener("change", onChange);
			return () => {
				list.removeEventListener("change", onChange);
			};
		},
		() => window.matchMedia(query).matches,
		() => false,
	);
};

export function useCandles() {
	const wide = useMediaQuery("(min-width: 768px)");
	const still = useMediaQuery("(prefers-reduced-motion: reduce)");
	const layout = wide ? fieldLayouts.wide : fieldLayouts.narrow;
	const [field, setField] = useState<CandleField>(() => createField(layout));

	useEffect(() => {
		let current = createField(layout);
		setField(current);
		if (still) return;
		let timer: ReturnType<typeof setTimeout>;
		const step = () => {
			const next = advance(current, Math.random);
			current = next.field;
			setField(current);
			timer = setTimeout(step, next.delay);
		};
		timer = setTimeout(step, firstDelay);
		return () => {
			clearTimeout(timer);
		};
	}, [layout, still]);

	return candlesOf(field);
}
