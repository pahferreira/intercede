import {
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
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
	const ref = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState<number | null>(null);

	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		setWidth(element.getBoundingClientRect().width);
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setWidth(entry.contentRect.width);
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, []);

	return [ref, width] as const;
};

export function useCandles() {
	const wide = useMediaQuery("(min-width: 768px)");
	const still = useMediaQuery("(prefers-reduced-motion: reduce)");
	const [box, width] = useWidth();
	const cols = width === null ? null : wideColumns(width);
	const layout = useMemo(() => {
		if (!wide) return fieldLayouts.narrow;
		return cols === null ? null : { ...fieldLayouts.wide, cols };
	}, [wide, cols]);
	const [field, setField] = useState<CandleField | null>(() => {
		return layout && createField(layout);
	});

	useEffect(() => {
		if (!layout) return;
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

	return { box, candles: field ? candlesOf(field) : [] };
}
