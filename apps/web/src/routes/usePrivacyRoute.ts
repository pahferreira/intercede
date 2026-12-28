import { useEffect, useState } from "react";

const readingLine = 1 / 3;

function topOf(id: string) {
	return (
		document.getElementById(id)?.getBoundingClientRect().top ??
		Number.POSITIVE_INFINITY
	);
}

function sectionInView<Id extends string>(sectionIds: readonly Id[]) {
	const scrolledToEnd =
		window.innerHeight + window.scrollY >=
		document.documentElement.scrollHeight - 1;
	if (scrolledToEnd && window.scrollY > 0) {
		const jumpedTo = sectionIds.find((id) => `#${id}` === window.location.hash);
		return jumpedTo && topOf(jumpedTo) < window.innerHeight
			? jumpedTo
			: sectionIds.at(-1);
	}
	const line = window.innerHeight * readingLine;
	return sectionIds.findLast((id) => topOf(id) <= line);
}

export function usePrivacyRoute<Id extends string>(sectionIds: readonly Id[]) {
	const [current, setCurrent] = useState(sectionIds[0]);

	useEffect(() => {
		const update = () => {
			setCurrent(sectionInView(sectionIds) ?? sectionIds[0]);
		};
		update();
		window.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		return () => {
			window.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
		};
	}, [sectionIds]);

	return { current };
}
