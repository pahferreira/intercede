import { expect, test } from "bun:test";
import { seeded } from "../SeededRandom";
import {
	advanceGathering,
	createGathering,
	dotsOf,
	firstDelay,
	type GatheringField,
	gatheringLayouts,
} from "./GatheringField";

const layouts = ["narrow", "wide"] as const;

const first = () => 0;

const steps = (field: GatheringField, count: number, random = first) => {
	let current = field;
	for (let step = 0; step < count; step++) {
		current = advanceGathering(current, random).field;
	}
	return current;
};

const fromCenter = (dot: { x: number; y: number }) => {
	return Math.hypot(dot.x - 50, dot.y - 50);
};

const unlitCount = (field: GatheringField) => {
	return dotsOf(field).filter((dot) => !dot.lit).length;
};

const fetchedByOutsider = (layout: (typeof layouts)[number]) => {
	const field = createGathering(gatheringLayouts[layout]);
	const { gathered } = gatheringLayouts[layout];
	for (let seed = 0; seed < 500; seed++) {
		const { phase } = steps(field, 1, seeded(seed));
		if (phase.name === "fetching" && phase.carrier >= gathered) {
			return {
				fetching: steps(field, 1, seeded(seed)),
				carrier: phase.carrier,
			};
		}
	}
	throw new Error("no scattered candle ever fetches");
};

test.each(layouts)(
	"the %s field starts still, with lit candles in the middle, 8 grey ones around them and 10 scattered",
	(layout) => {
		const { gathered } = gatheringLayouts[layout];
		const dots = dotsOf(createGathering(gatheringLayouts[layout]));
		const group = dots.slice(0, gathered);
		const ring = dots.slice(gathered, gathered + 8);
		const scattered = dots.slice(gathered + 8);

		expect(group.every((dot) => dot.lit)).toBe(true);
		expect(ring.every((dot) => !dot.lit)).toBe(true);
		expect(scattered).toHaveLength(10);
		expect(new Set(scattered.map((dot) => dot.lit))).toEqual(
			new Set([true, false]),
		);
		expect(Math.min(...ring.map(fromCenter))).toBeGreaterThan(
			Math.max(...group.map(fromCenter)),
		);
		expect(dots.some((dot) => dot.moving || dot.glowing)).toBe(false);
		expect(firstDelay).toBe(1800);
	},
);

test.each(layouts)(
	"the %s field is laid out the same way every time",
	(layout) => {
		expect(createGathering(gatheringLayouts[layout])).toEqual(
			createGathering(gatheringLayouts[layout]),
		);
	},
);

test("a lit candle goes out to a grey one, both travel to the group, then the grey one lights up", () => {
	const start = createGathering(gatheringLayouts.wide);
	const before = dotsOf(start);

	const fetching = advanceGathering(start, first);
	if (fetching.field.phase.name !== "fetching") throw new Error("not fetching");
	const { carrier, target } = fetching.field.phase;
	const out = dotsOf(fetching.field);
	expect(fetching.delay).toBe(1700);
	expect(before[carrier]?.lit).toBe(true);
	expect(before[target]?.lit).toBe(false);
	expect(out[carrier]?.x).not.toBe(before[carrier]?.x);
	expect(out.filter((dot) => dot.moving).map((dot) => dot.id)).toEqual(
		[carrier, target].sort((a, b) => a - b),
	);

	const returning = advanceGathering(fetching.field, first);
	const back = dotsOf(returning.field);
	expect(returning.delay).toBe(1500);
	expect(back[carrier]).toEqual({
		...(before[carrier] as (typeof back)[number]),
		moving: true,
	});
	expect(fromCenter(back[target] as (typeof back)[number])).toBeLessThan(
		fromCenter(before[target] as (typeof back)[number]),
	);
	expect(back[target]?.lit).toBe(false);

	const lighting = advanceGathering(returning.field, first);
	expect(lighting.delay).toBe(900);
	expect(dotsOf(lighting.field)[target]).toMatchObject({
		lit: true,
		glowing: true,
	});

	const resting = advanceGathering(lighting.field, first);
	expect(resting.delay).toBe(1200);
	expect(dotsOf(resting.field).some((dot) => dot.moving || dot.glowing)).toBe(
		false,
	);
});

test.each(layouts)(
	"in the %s field, a scattered lit candle that fetches stays in the group",
	(layout) => {
		const start = createGathering(gatheringLayouts[layout]);
		const { fetching, carrier } = fetchedByOutsider(layout);
		const settled = steps(fetching, 3);

		expect(start.dots[carrier]?.inGroup).toBe(false);
		expect(settled.dots[carrier]?.inGroup).toBe(true);
		expect(settled.dots[carrier]?.rest).not.toEqual(start.dots[carrier]?.rest);
		expect(steps(settled, 4).dots[carrier]?.rest).toEqual(
			settled.dots[carrier]?.rest as { x: number; y: number },
		);
	},
);

test.each(
	layouts.flatMap((layout) => [1, 2, 3].map((seed) => ({ layout, seed }))),
)(
	"in the $layout field, every grey ends lit in the group, then all returns to the start (seed $seed)",
	({ layout, seed }) => {
		const start = createGathering(gatheringLayouts[layout]);
		const random = seeded(seed);
		const done = steps(start, unlitCount(start) * 4, random);

		expect(unlitCount(done)).toBe(0);
		const fetched = done.dots.filter((_, index) => !start.dots[index]?.lit);
		expect(fetched.every((dot) => dot.inGroup)).toBe(true);
		const spots = done.dots.map((dot) => `${dot.rest.x},${dot.rest.y}`);
		expect(new Set(spots).size).toBe(spots.length);
		for (const dot of dotsOf(done)) {
			expect(dot.x).toBeGreaterThan(0);
			expect(dot.x).toBeLessThan(100);
			expect(dot.y).toBeGreaterThan(0);
			expect(dot.y).toBeLessThan(100);
		}

		const full = advanceGathering(done, random);
		expect(full.delay).toBe(2600);
		expect(dotsOf(full.field)).toEqual(dotsOf(done));

		const reset = advanceGathering(full.field, random);
		expect(reset.delay).toBe(2200);
		expect(reset.field).toEqual(start);
	},
);
