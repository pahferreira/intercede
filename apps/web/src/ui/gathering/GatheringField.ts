import { seeded } from "../SeededRandom";

type GatheringLayout = {
	aspect: number;
	slot: number;
	gathered: number;
	ring: { size: number; radius: number; stretch: number };
	scattered: { size: number; seed: number; gap: number };
};

type Point = { x: number; y: number };

type Dot = { rest: Point; lit: boolean; inGroup: boolean };

type Phase =
	| { name: "resting" }
	| { name: "fetching"; carrier: number; target: number }
	| { name: "returning"; carrier: number; target: number }
	| { name: "lighting"; carrier: number; target: number }
	| { name: "full" };

export type GatheringField = {
	layout: GatheringLayout;
	dots: readonly Dot[];
	phase: Phase;
};

type GatheringDot = Point & {
	id: number;
	lit: boolean;
	moving: boolean;
	glowing: boolean;
};

type Step = { field: GatheringField; delay: number };

export const gatheringLayouts = {
	narrow: {
		aspect: 2.2,
		slot: 8.5,
		gathered: 6,
		ring: { size: 8, radius: 36, stretch: 2.5 },
		scattered: { size: 10, seed: 23, gap: 10 },
	},
	wide: {
		aspect: 1.4,
		slot: 7,
		gathered: 7,
		ring: { size: 8, radius: 40, stretch: 1.2 },
		scattered: { size: 10, seed: 53, gap: 9 },
	},
} as const satisfies Record<string, GatheringLayout>;

export const firstDelay = 1800;

const move = 1400;
const reach = 0.86;
const nearest = 2;
const goldenAngle = 2.39996;
const top = -Math.PI / 2;
const center: Point = { x: 50, y: 50 };
const ringWobble = [1.08, 0.94, 1] as const;
const scatteredLitShare = 0.4;
const maxTries = 2000;

const around = (
	layout: GatheringLayout,
	angle: number,
	radius: Point,
): Point => {
	return {
		x: center.x + (Math.cos(angle) * radius.x) / layout.aspect,
		y: center.y + Math.sin(angle) * radius.y,
	};
};

const groupSlot = (layout: GatheringLayout, place: number) => {
	const radius = layout.slot * Math.sqrt(place + 0.5);
	return around(layout, top + place * goldenAngle, { x: radius, y: radius });
};

const distanceBetween = (layout: GatheringLayout, a: Point, b: Point) => {
	return Math.hypot((a.x - b.x) * layout.aspect, a.y - b.y);
};

const gatheredDots = (layout: GatheringLayout): Dot[] => {
	return Array.from({ length: layout.gathered }, (_, place) => {
		return { rest: groupSlot(layout, place), lit: true, inGroup: true };
	});
};

const ringDots = (layout: GatheringLayout): Dot[] => {
	const { size, radius, stretch } = layout.ring;
	return Array.from({ length: size }, (_, place) => {
		const angle =
			top + ((place + 0.5) * 2 * Math.PI) / size + (place % 2 ? 0.18 : -0.12);
		const distance = radius * (ringWobble[place % ringWobble.length] ?? 1);
		return {
			rest: around(layout, angle, { x: distance * stretch, y: distance }),
			lit: false,
			inGroup: false,
		};
	});
};

const scatteredDots = (layout: GatheringLayout, placed: readonly Dot[]) => {
	const { size, seed, gap } = layout.scattered;
	const random = seeded(seed);
	const clearance = layout.slot * Math.sqrt(placed.length + size) + 4;
	const scattered: Dot[] = [];
	for (let tries = 0; scattered.length < size && tries < maxTries; tries++) {
		const rest = { x: 6 + random() * 88, y: 8 + random() * 84 };
		if (distanceBetween(layout, rest, center) < clearance) continue;
		const crowded = [...placed, ...scattered].some((dot) => {
			return distanceBetween(layout, dot.rest, rest) < gap;
		});
		if (crowded) continue;
		scattered.push({ rest, lit: random() < scatteredLitShare, inGroup: false });
	}
	return scattered;
};

export function createGathering(layout: GatheringLayout): GatheringField {
	const placed = [...gatheredDots(layout), ...ringDots(layout)];
	return {
		layout,
		dots: [...placed, ...scatteredDots(layout, placed)],
		phase: { name: "resting" },
	};
}

const reachingPoint = (from: Point, to: Point): Point => {
	return {
		x: from.x + (to.x - from.x) * reach,
		y: from.y + (to.y - from.y) * reach,
	};
};

export function dotsOf({ dots, phase }: GatheringField): GatheringDot[] {
	const pair = "target" in phase ? phase : undefined;
	return dots.map((dot, id) => {
		const reaching = phase.name === "fetching" && phase.carrier === id;
		const target = pair && dots[pair.target];
		const at =
			reaching && target ? reachingPoint(dot.rest, target.rest) : dot.rest;
		return {
			id,
			...at,
			lit: dot.lit,
			moving: pair?.carrier === id || pair?.target === id,
			glowing: phase.name === "lighting" && phase.target === id,
		};
	});
}

const pick = (choices: readonly number[], random: () => number) => {
	return choices[Math.floor(random() * choices.length)] as number;
};

const fetchFrom = (field: GatheringField, random: () => number): Step => {
	const { layout, dots } = field;
	const indexes = dots.map((_, index) => index);
	const unlit = indexes.filter((index) => !dots[index]?.lit);
	if (unlit.length === 0) {
		return { field: { ...field, phase: { name: "full" } }, delay: 2600 };
	}
	const target = pick(unlit, random);
	const toTarget = (index: number) => {
		return distanceBetween(
			layout,
			(dots[index] as Dot).rest,
			(dots[target] as Dot).rest,
		);
	};
	const closest = indexes
		.filter((index) => dots[index]?.lit)
		.sort((a, b) => toTarget(a) - toTarget(b))
		.slice(0, nearest);
	const carrier = pick(closest, random);
	return {
		field: { ...field, phase: { name: "fetching", carrier, target } },
		delay: move + 300,
	};
};

const gather = (field: GatheringField, joining: readonly number[]) => {
	const dots = [...field.dots];
	for (const index of joining) {
		const dot = dots[index] as Dot;
		if (dot.inGroup) continue;
		const place = dots.filter((other) => other.inGroup).length;
		dots[index] = {
			...dot,
			rest: groupSlot(field.layout, place),
			inGroup: true,
		};
	}
	return dots;
};

export function advanceGathering(
	field: GatheringField,
	random: () => number,
): Step {
	const { phase } = field;
	switch (phase.name) {
		case "resting":
			return fetchFrom(field, random);
		case "fetching":
			return {
				field: {
					...field,
					dots: gather(field, [phase.target, phase.carrier]),
					phase: { ...phase, name: "returning" },
				},
				delay: move + 100,
			};
		case "returning":
			return {
				field: {
					...field,
					dots: field.dots.map((dot, index) => {
						return index === phase.target ? { ...dot, lit: true } : dot;
					}),
					phase: { ...phase, name: "lighting" },
				},
				delay: 900,
			};
		case "lighting":
			return { field: { ...field, phase: { name: "resting" } }, delay: 1200 };
		case "full":
			return { field: createGathering(field.layout), delay: 2200 };
	}
}
