import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
	advance,
	type CandleField,
	candlesOf,
	createField,
	fieldLayouts,
	firstDelay,
	wideColumns,
} from "./CandleField";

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

const useWidth = () => {
	const [element, setElement] = useState<HTMLElement | null>(null);
	const [width, setWidth] = useState(0);

	useEffect(() => {
		if (!element) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setWidth(entry.contentRect.width);
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, [element]);

	return [setElement, width] as const;
};

export function useCandles() {
	const wide = useMediaQuery("(min-width: 768px)");
	const still = useMediaQuery("(prefers-reduced-motion: reduce)");
	const [box, width] = useWidth();
	const cols = wideColumns(width);
	const layout = useMemo(() => {
		return wide ? { ...fieldLayouts.wide, cols } : fieldLayouts.narrow;
	}, [wide, cols]);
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

	return { box, candles: candlesOf(field) };
}
