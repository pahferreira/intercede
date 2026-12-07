import { useEffect, useRef, useState } from "react";

const Phase = {
	Typing: "typing",
	Deleting: "deleting",
} as const;

type Cursor = {
	sample: number;
	length: number;
	phase: (typeof Phase)[keyof typeof Phase];
};

const Mode = {
	Running: "running",
	Paused: "paused",
	Still: "still",
} as const;

export const typingDelays = {
	first: 600,
	type: 60,
	hold: 2000,
	delete: 30,
	next: 500,
	resume: 2000,
} as const;

const sampleAt = (samples: readonly string[], index: number) => {
	return samples[index] ?? "";
};

const advance = (cursor: Cursor, samples: readonly string[]) => {
	const full = sampleAt(samples, cursor.sample).length;
	if (cursor.phase === Phase.Typing) {
		const length = Math.min(cursor.length + 1, full);
		return length < full
			? { cursor: { ...cursor, length }, delay: typingDelays.type }
			: {
					cursor: { ...cursor, length, phase: Phase.Deleting },
					delay: typingDelays.hold,
				};
	}
	const length = Math.max(cursor.length - 1, 0);
	return length > 0
		? { cursor: { ...cursor, length }, delay: typingDelays.delete }
		: {
				cursor: {
					sample: (cursor.sample + 1) % samples.length,
					length,
					phase: Phase.Typing,
				},
				delay: typingDelays.next,
			};
};

const start: Cursor = { sample: 0, length: 0, phase: Phase.Typing };

export function useTypingExample(options: {
	samples: readonly string[];
	paused: boolean;
	reducedMotion: boolean;
}) {
	const [cursor, setCursor] = useState(start);
	const cursorRef = useRef(start);
	const samplesRef = useRef(options.samples);
	const resuming = useRef(false);
	samplesRef.current = options.samples;
	const mode = options.reducedMotion
		? Mode.Still
		: options.paused
			? Mode.Paused
			: Mode.Running;
	const running = mode === Mode.Running;

	useEffect(() => {
		if (!running) {
			resuming.current = true;
			return;
		}
		const show = (next: Cursor) => {
			cursorRef.current = next;
			setCursor(next);
		};
		let current: Cursor = resuming.current
			? {
					...cursorRef.current,
					length: sampleAt(samplesRef.current, cursorRef.current.sample).length,
					phase: Phase.Deleting,
				}
			: cursorRef.current;
		let timer: ReturnType<typeof setTimeout>;
		const step = () => {
			const next = advance(current, samplesRef.current);
			current = next.cursor;
			show(current);
			timer = setTimeout(step, next.delay);
		};
		show(current);
		timer = setTimeout(
			step,
			resuming.current ? typingDelays.resume : typingDelays.first,
		);
		return () => {
			clearTimeout(timer);
		};
	}, [running]);

	if (mode === Mode.Still) {
		return { text: sampleAt(options.samples, 0), caret: false };
	}
	const sample = sampleAt(options.samples, cursor.sample);
	if (mode === Mode.Paused) {
		return { text: sample, caret: false };
	}
	return { text: sample.slice(0, cursor.length), caret: true };
}
