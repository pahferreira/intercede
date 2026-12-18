import { expect, test } from "bun:test";
import { languages } from "../../src/intentions";
import { catalog } from "./catalog";
import { entries } from "./entries";

test("every relevant Intention is in the Catalog, in the Entry's Language or, for an English Entry, reached through its Translation", () => {
	const languageOf = new Map(
		catalog.map(({ key, language }) => [key, language]),
	);
	for (const entry of entries) {
		for (const key of entry.relevant) {
			const reachable = entry.language === "en" ? languages : [entry.language];
			expect({
				key,
				reachable: reachable.some(
					(language) => language === languageOf.get(key),
				),
			}).toEqual({ key, reachable: true });
		}
	}
});

test("some English Entries can only be answered through Translations", () => {
	const languageOf = new Map(
		catalog.map(({ key, language }) => [key, language]),
	);
	expect(
		entries.some(
			(entry) =>
				entry.language === "en" &&
				entry.relevant.every((key) => languageOf.get(key) === "pt"),
		),
	).toBe(true);
});

test("the fixtures cover every Language", () => {
	for (const language of languages) {
		expect(catalog.some((intention) => intention.language === language)).toBe(
			true,
		);
		expect(entries.some((entry) => entry.language === language)).toBe(true);
	}
});
