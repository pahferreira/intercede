import { expect, test } from "bun:test";
import {
	advance,
	type CandleField,
	candlesOf,
	createField,
	fieldLayouts,
	firstDelay,
	wideColumns,
} from "./CandleField";

const first = () => 0;

const litCount = (field: CandleField) => {
	return candlesOf(field).filter((candle) => candle.lit).length;
};

const lightOne = (field: CandleField) => {
	const reaching = advance(field, first).field;
	const lighting = advance(reaching, first).field;
	return advance(lighting, first).field;
};

test.each(["narrow", "wide"] as const)(
	"the %s field starts with one lit candle and nothing moving",
	(layout) => {
		const candles = candlesOf(createField(fieldLayouts[layout]));

		expect(candles.length).toBeGreaterThan(10);
		expect(candles.filter((candle) => candle.lit)).toHaveLength(1);
		expect(candles.some((candle) => candle.moving)).toBe(false);
	},
);

test("the field is laid out the same way every time", () => {
	expect(candlesOf(createField(fieldLayouts.wide))).toEqual(
		candlesOf(createField(fieldLayouts.wide)),
	);
});

test("the first candle is lit nearest where the layout starts it", () => {
	const field = createField(fieldLayouts.narrow);
	const [x, y] = fieldLayouts.narrow.start;
	const distance = (candle: { x: number; y: number }) => {
		return Math.abs(candle.x - x) + Math.abs(candle.y - y);
	};
	const candles = candlesOf(field);
	const lit = candles.find((candle) => candle.lit);

	if (!lit) throw new Error("no candle is lit");
	expect(Math.min(...candles.map(distance))).toBe(distance(lit));
	expect(firstDelay).toBe(900);
});

test("the lit candle reaches toward the nearest unlit one, lights it, and returns", () => {
	const resting = createField(fieldLayouts.narrow);
	const before = candlesOf(resting);
	const carrier = before.findIndex((candle) => candle.lit);

	const reaching = advance(resting, first);
	const reached = candlesOf(reaching.field);
	expect(reaching.delay).toBe(1500);
	expect(reached[carrier]?.moving).toBe(true);
	expect(reached[carrier]?.x).not.toBe(before[carrier]?.x);
	expect(litCount(reaching.field)).toBe(1);

	const lighting = advance(reaching.field, first);
	expect(lighting.delay).toBe(650);
	expect(litCount(lighting.field)).toBe(2);

	const returning = advance(lighting.field, first);
	const returned = candlesOf(returning.field);
	expect(returning.delay).toBe(2100);
	const home = before[carrier];
	if (!home) throw new Error("no candle carries the flame");
	expect(returned[carrier]).toEqual({ ...home, moving: true });
	expect(litCount(returning.field)).toBe(2);
});

test("the newly lit candle carries the flame on", () => {
	const lit = lightOne(createField(fieldLayouts.narrow));
	const carrierBefore = candlesOf(lit).findIndex((candle) => candle.moving);

	const next = advance(lit, first).field;
	const moving = candlesOf(next).findIndex((candle) => candle.moving);

	expect(moving).not.toBe(-1);
	expect(moving).not.toBe(carrierBefore);
	expect(litCount(next)).toBe(2);
});

test("once every candle is lit, they rest, then all but one go out", () => {
	let field = createField(fieldLayouts.narrow);
	const total = candlesOf(field).length;
	while (litCount(field) < total) {
		field = lightOne(field);
	}

	const full = advance(field, first);
	expect(full.delay).toBe(2400);
	expect(litCount(full.field)).toBe(total);
	expect(candlesOf(full.field).some((candle) => candle.moving)).toBe(false);

	const dimmed = advance(full.field, first);
	expect(dimmed.delay).toBe(1800);
	expect(litCount(dimmed.field)).toBe(1);

	expect(litCount(advance(dimmed.field, first).field)).toBe(1);
});

test("the wide field keeps its six columns until its box outgrows them", () => {
	expect(wideColumns(0)).toBe(6);
	expect(wideColumns(144)).toBe(6);
	expect(wideColumns(540)).toBe(6);
});

test("the wide field gains a column for about every 90px of box", () => {
	expect(wideColumns(656)).toBe(7);
	expect(wideColumns(816)).toBe(9);
	expect(wideColumns(1296)).toBe(14);
});

test("a wider field adds candles and keeps them all inside its box", () => {
	const six = candlesOf(createField(fieldLayouts.wide));
	const nine = candlesOf(createField({ ...fieldLayouts.wide, cols: 9 }));

	expect(nine.length).toBeGreaterThan(six.length);
	for (const candle of nine) {
		expect(candle.x).toBeGreaterThan(0);
		expect(candle.x).toBeLessThan(100);
	}
});
