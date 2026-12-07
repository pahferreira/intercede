import { afterEach, expect, jest, test } from "bun:test";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderAt } from "../../test/render";
import { typingDelays } from "./useTypingExample";

const entryLabel = "What would you like to pray for today?";

const tick = 10;

const afterSixLetters = typingDelays.first + typingDelays.type * 5;

const afterMs = (ms: number) => {
	act(() => {
		jest.advanceTimersByTime(ms);
	});
};

const entryField = () => screen.getByRole("textbox");

const exampleLayer = () => {
	return entryField().parentElement?.querySelector("[aria-hidden='true']");
};

const typedExample = () => exampleLayer()?.textContent;

const hasCaret = () => Boolean(exampleLayer()?.querySelector("span"));

const watchExample = (ms: number) => {
	const seen: string[] = [];
	for (let elapsed = 0; elapsed < ms; elapsed += tick) {
		afterMs(tick);
		const text = typedExample() ?? "";
		if (seen.at(-1) !== text) seen.push(text);
	}
	return seen;
};

const preferMotion = (preference: "reduce" | "no-preference") => {
	Reflect.get(window, "happyDOM").settings.device.prefersReducedMotion =
		preference;
};

afterEach(() => {
	jest.useRealTimers();
	preferMotion("no-preference");
});

test("sample Entries type out and delete one at a time, in order, and loop", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	await screen.findByRole("textbox", { name: entryLabel });

	const seen = watchExample(60_000);
	const fullSamples = seen.filter((text, index) => {
		const before = seen[index - 1]?.length ?? 0;
		const after = seen[index + 1]?.length ?? 0;
		return before < text.length && after < text.length;
	});

	expect(seen.slice(0, 4)).toEqual(["", "F", "Fo", "For"]);
	expect(fullSamples.slice(0, 5)).toEqual([
		"For the families",
		"For the health of the elderly",
		"For youth groups",
		"For Catholic communities and groups",
		"For the families",
	]);
});

test("the sample is typed at a caret that follows it", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	await screen.findByRole("textbox", { name: entryLabel });

	afterMs(afterSixLetters);

	expect(typedExample()).toBe("For th");
	expect(hasCaret()).toBe(true);
});

test("focusing the field stops the sample in full and without a caret", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	const field = await screen.findByRole("textbox", { name: entryLabel });
	afterMs(afterSixLetters);

	act(() => {
		field.focus();
	});
	afterMs(10_000);

	expect(typedExample()).toBe("For the families");
	expect(hasCaret()).toBe(false);
});

test("the sample disappears as soon as the field has text", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	const field = await screen.findByRole("textbox", { name: entryLabel });
	afterMs(1000);

	act(() => {
		field.focus();
	});
	fireEvent.change(field, { target: { value: "M" } });

	expect(exampleLayer()).toBeNull();
});

test("blurring an empty field starts the samples again after 2s", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	const field = await screen.findByRole("textbox", { name: entryLabel });
	afterMs(1000);
	act(() => {
		field.focus();
	});

	act(() => {
		field.blur();
	});
	afterMs(typingDelays.resume - tick);
	expect(typedExample()).toBe("For the families");

	afterMs(2 * tick);
	expect(typedExample()).toBe("For the familie");
	expect(hasCaret()).toBe(true);
});

test("blurring a field with text keeps the sample hidden", async () => {
	jest.useFakeTimers();
	await renderAt("/pray", "en");
	const field = await screen.findByRole("textbox", { name: entryLabel });
	act(() => {
		field.focus();
	});
	fireEvent.change(field, { target: { value: "My family" } });

	act(() => {
		field.blur();
	});
	afterMs(10_000);

	expect(exampleLayer()).toBeNull();
});

test.each([
	["en", "For the families"],
	["pt-BR", "Pelas famílias"],
] as const)(
	"with reduced motion in %s the first sample stays still",
	async (locale, sample) => {
		preferMotion("reduce");
		jest.useFakeTimers();
		await renderAt("/pray", locale);
		await screen.findByRole("textbox");

		afterMs(30_000);

		expect(typedExample()).toBe(sample);
		expect(hasCaret()).toBe(false);
	},
);

test.each([
	["en", entryLabel, "For example: For the families"],
	[
		"pt-BR",
		"Pelo que você quer interceder hoje?",
		"Por exemplo: Pelas famílias",
	],
] as const)(
	"in %s the field is described by one still example, and the animation is hidden",
	async (locale, label, description) => {
		jest.useFakeTimers();
		await renderAt("/pray", locale);
		const field = await screen.findByRole("textbox", { name: label });
		afterMs(5000);

		const describedBy = (field.getAttribute("aria-describedby") ?? "")
			.split(" ")
			.map((id) => document.getElementById(id)?.textContent)
			.join(" ");

		expect(describedBy).toBe(description);
		expect(field.getAttribute("placeholder")).toBeNull();
		expect(exampleLayer()?.getAttribute("aria-hidden")).toBe("true");
		expect(
			exampleLayer()?.querySelectorAll("a, button, input, [tabindex]"),
		).toHaveLength(0);
	},
);
