import { useEffect, useRef, useState } from "react";

const Phase = {
	Typing: "typing",
	Deleting: "deleting",
} as const;

type Typing = {
	index: number;
	length: number;
	phase: (typeof Phase)[keyof typeof Phase];
};

export type TypingExampleOptions = {
	samples: readonly string[];
	paused: boolean;
	still: boolean;
};

const firstDelay = 600;
const typeDelay = 60;
const holdDelay = 2000;
const deleteDelay = 30;
const nextDelay = 500;
const resumeDelay = 2000;

const advance = (typing: Typing, samples: readonly string[]) => {
	const full = samples[typing.index]?.length ?? 0;
	if (typing.phase === Phase.Typing) {
		const length = Math.min(typing.length + 1, full);
		return length < full
			? { typing: { ...typing, length }, delay: typeDelay }
			: {
					typing: { ...typing, length, phase: Phase.Deleting },
					delay: holdDelay,
				};
	}
	const length = Math.max(typing.length - 1, 0);
	return length > 0
		? { typing: { ...typing, length }, delay: deleteDelay }
		: {
				typing: {
					index: (typing.index + 1) % samples.length,
					length,
					phase: Phase.Typing,
				},
				delay: nextDelay,
			};
};

const start: Typing = { index: 0, length: 0, phase: Phase.Typing };

export function useTypingExample(options: TypingExampleOptions) {
	const [typing, setTyping] = useState(start);
	const latest = useRef(start);
	const samples = useRef(options.samples);
	const interrupted = useRef(false);
	samples.current = options.samples;
	const halted = options.paused || options.still;

	useEffect(() => {
		if (halted) {
			interrupted.current = true;
			return;
		}
		let current = interrupted.current
			? {
					index: latest.current.index,
					length: samples.current[latest.current.index]?.length ?? 0,
					phase: Phase.Deleting,
				}
			: latest.current;
		let timer: ReturnType<typeof setTimeout>;
		const step = () => {
			const next = advance(current, samples.current);
			current = next.typing;
			latest.current = current;
			setTyping(current);
			timer = setTimeout(step, next.delay);
		};
		latest.current = current;
		setTyping(current);
		timer = setTimeout(step, interrupted.current ? resumeDelay : firstDelay);
		return () => {
			clearTimeout(timer);
		};
	}, [halted]);

	if (options.still) {
		return { text: options.samples[0] ?? "", caret: false };
	}
	const sample = options.samples[typing.index] ?? "";
	if (options.paused) {
		return { text: sample, caret: false };
	}
	return { text: sample.slice(0, typing.length), caret: true };
}
