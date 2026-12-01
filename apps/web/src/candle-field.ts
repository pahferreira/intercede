type FieldLayout = {
	cols: number;
	rows: number;
	skip: number;
	avoid: readonly [number, number, number, number] | null;
	aspect: number;
	start: readonly [number, number];
	seed: number;
};

type Candle = {
	id: number;
	x: number;
	y: number;
	lit: boolean;
	moving: boolean;
};

type Point = { x: number; y: number };

type Phase =
	| { name: "resting" }
	| { name: "reaching"; target: number }
	| { name: "lighting"; target: number }
	| { name: "returning"; target: number }
	| { name: "full" };

export type CandleField = {
	layout: FieldLayout;
	homes: readonly Point[];
	lit: readonly boolean[];
	carrier: number;
	phase: Phase;
};

type Step = { field: CandleField; delay: number };

export const fieldLayouts = {
	narrow: {
		cols: 9,
		rows: 4,
		skip: 0.12,
		avoid: null,
		aspect: 1.6,
		start: [20, 50],
		seed: 23,
	},
	wide: {
		cols: 16,
		rows: 7,
		skip: 0.18,
		avoid: [7, 55, 10, 92],
		aspect: 2,
		start: [80, 50],
		seed: 23,
	},
} as const satisfies Record<string, FieldLayout>;

export const firstDelay = 900;

const move = 1400;
const reach = 0.82;
const nearest = 3;

const seeded = (seed: number) => {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

const inside = (avoid: FieldLayout["avoid"], x: number, y: number) => {
	if (!avoid) return false;
	const [left, right, top, bottom] = avoid;
	return x > left && x < right && y > top && y < bottom;
};

const layOut = (layout: FieldLayout) => {
	const random = seeded(layout.seed);
	const homes: Point[] = [];
	for (let row = 0; row < layout.rows; row++) {
		for (let col = 0; col < layout.cols; col++) {
			const x = ((col + 0.2 + random() * 0.6) / layout.cols) * 100;
			const y = ((row + 0.2 + random() * 0.6) / layout.rows) * 100;
			if (inside(layout.avoid, x, y)) continue;
			if (random() < layout.skip) continue;
			homes.push({ x, y });
		}
	}
	return homes;
};

const closestTo = (
	homes: readonly Point[],
	[x, y]: readonly [number, number],
) => {
	let best = 0;
	let bestDistance = Number.POSITIVE_INFINITY;
	homes.forEach((home, index) => {
		const distance = Math.abs(home.x - x) + Math.abs(home.y - y);
		if (distance < bestDistance) {
			bestDistance = distance;
			best = index;
		}
	});
	return best;
};

export function createField(layout: FieldLayout): CandleField {
	const homes = layOut(layout);
	const carrier = closestTo(homes, layout.start);
	return {
		layout,
		homes,
		lit: homes.map((_, index) => index === carrier),
		carrier,
		phase: { name: "resting" },
	};
}

const reachingPoint = (field: CandleField, target: number): Point => {
	const from = field.homes[field.carrier] as Point;
	const to = field.homes[target] as Point;
	return {
		x: from.x + (to.x - from.x) * reach,
		y: from.y + (to.y - from.y) * reach,
	};
};

export function candlesOf(field: CandleField): Candle[] {
	const { phase } = field;
	const away = phase.name === "reaching" || phase.name === "lighting";
	const inMotion = away || phase.name === "returning";
	return field.homes.map((home, index) => {
		const carrying = index === field.carrier;
		const at = carrying && away ? reachingPoint(field, phase.target) : home;
		return {
			id: index,
			x: at.x,
			y: at.y,
			lit: field.lit[index] ?? false,
			moving: carrying && inMotion,
		};
	});
}

const distanceBetween = (layout: FieldLayout, a: Point, b: Point) => {
	const dx = (a.x - b.x) * layout.aspect;
	const dy = a.y - b.y;
	return dx * dx + dy * dy;
};

const reachFrom = (field: CandleField, random: () => number): Step => {
	const from = field.homes[field.carrier] as Point;
	const unlit = field.homes
		.map((_, index) => index)
		.filter((index) => !field.lit[index]);
	if (unlit.length === 0) {
		return { field: { ...field, phase: { name: "full" } }, delay: 2400 };
	}
	unlit.sort(
		(a, b) =>
			distanceBetween(field.layout, from, field.homes[a] as Point) -
			distanceBetween(field.layout, from, field.homes[b] as Point),
	);
	const choices = Math.min(nearest, unlit.length);
	const target = unlit[Math.floor(random() * choices)] as number;
	return {
		field: { ...field, phase: { name: "reaching", target } },
		delay: move + 100,
	};
};

export function advance(field: CandleField, random: () => number): Step {
	const { phase } = field;
	switch (phase.name) {
		case "resting":
			return reachFrom(field, random);
		case "reaching":
			return {
				field: {
					...field,
					lit: field.lit.map((lit, index) => lit || index === phase.target),
					phase: { name: "lighting", target: phase.target },
				},
				delay: 650,
			};
		case "lighting":
			return {
				field: { ...field, phase: { name: "returning", target: phase.target } },
				delay: move + 700,
			};
		case "returning":
			return reachFrom(
				{ ...field, carrier: phase.target, phase: { name: "resting" } },
				random,
			);
		case "full":
			return {
				field: {
					...field,
					lit: field.lit.map((_, index) => index === field.carrier),
					phase: { name: "resting" },
				},
				delay: 1800,
			};
	}
}
