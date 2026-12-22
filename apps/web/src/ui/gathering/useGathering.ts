import { useEffect, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import {
	advanceGathering,
	createGathering,
	dotsOf,
	firstDelay,
	gatheringLayouts,
} from "./GatheringField";

export function useGathering() {
	const wide = useMediaQuery("(min-width: 768px)");
	const still = useMediaQuery("(prefers-reduced-motion: reduce)");
	const layout = wide ? gatheringLayouts.wide : gatheringLayouts.narrow;
	const [field, setField] = useState(() => createGathering(layout));

	useEffect(() => {
		let current = createGathering(layout);
		setField(current);
		if (still) return;
		let timer: ReturnType<typeof setTimeout>;
		const step = () => {
			const next = advanceGathering(current, Math.random);
			current = next.field;
			setField(current);
			timer = setTimeout(step, next.delay);
		};
		timer = setTimeout(step, firstDelay);
		return () => {
			clearTimeout(timer);
		};
	}, [layout, still]);

	return dotsOf(field);
}
