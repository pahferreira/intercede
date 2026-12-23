import { expect, test } from "bun:test";
import type { SearchEvent, Suggestion } from "@intercede/api";
import {
	act,
	cleanup,
	fireEvent,
	screen,
	within,
} from "@testing-library/react";
import { type Commit, renderAt, searchOf } from "../../test/render";
import { type Locale, locales } from "../i18n";

const brotherJob: Suggestion = {
	intentionId: "0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a61",
	text: "For my brother's new job",
	whyNote: "About work",
};

const fatherChemo = {
	intentionId: "1c7a8f9e-4d1f-4b9e-8b54-4a2d3e5c6b72",
	text: "For my father, who started chemotherapy",
	original: "Pelo meu pai, que começou a quimioterapia",
	translatedFrom: "pt",
	whyNote: "About health",
} satisfies Suggestion;

const answered: SearchEvent[] = [
	{ type: "note_delta", data: { text: "Here are some people to pray for." } },
	{
		type: "suggestions",
		data: {
			match: "close",
			suggestions: [brotherJob, fatherChemo],
			unattended: 0,
		},
	},
	{ type: "done", data: {} },
];

const labels = {
	en: {
		entry: "What would you like to pray for today?",
		start: "Start",
		select: "Commit to pray for this intention",
		commit: "I commit!",
		committed: "You committed to pray for these intentions:",
		translated: "Translated from Portuguese",
		show: "Show original",
		showName: "Show original in Portuguese",
		hide: "Hide original",
		hideName: "Hide original in Portuguese",
	},
	"pt-BR": {
		entry: "Pelo que você quer interceder hoje?",
		start: "Começar",
		select: "Comprometer-me a rezar por esta intenção",
		commit: "Eu me comprometo!",
		committed: "Você se comprometeu a rezar por estas intenções:",
		translated: "Traduzido do português",
		show: "Mostrar original",
		showName: "Mostrar original em português",
		hide: "Ocultar original",
		hideName: "Ocultar original em português",
	},
} as const;

const commitsWithOriginalText =
	(batches: string[][]): Commit =>
	async ({ intentionIds }) => {
		batches.push(intentionIds);
		return {
			ok: true,
			value: [
				{ intentionId: brotherJob.intentionId, text: brotherJob.text },
				{ intentionId: fatherChemo.intentionId, text: fatherChemo.original },
			].filter(({ intentionId }) => intentionIds.includes(intentionId)),
		};
	};

async function openSuggestions(
	locale: Locale,
	commit: Commit = commitsWithOriginalText([]),
) {
	const rendered = await renderAt(
		"/pray",
		locale,
		undefined,
		searchOf(answered),
		commit,
	);
	fireEvent.change(
		await screen.findByRole("textbox", { name: labels[locale].entry }),
		{ target: { value: "People going through an illness" } },
	);
	fireEvent.click(screen.getByRole("button", { name: labels[locale].start }));
	await screen.findByText(fatherChemo.text);
	return rendered;
}

function cardOf(text: string) {
	const card = screen.getByText(text).closest("article");
	if (!card) throw new Error(`no card shows "${text}"`);
	return within(card);
}

function expectOriginalToggles(locale: Locale) {
	const card = cardOf(fatherChemo.text);
	const { translated, show, showName, hide, hideName } = labels[locale];

	expect(card.getByText(translated)).toBeDefined();
	const original = card.getByText(fatherChemo.original);
	expect(original.hidden).toBe(true);
	expect(original.lang).toBe("pt");

	const toggle = card.getByRole("button", { name: showName, expanded: false });
	expect(toggle.textContent).toBe(show);
	fireEvent.click(toggle);

	expect(original.hidden).toBe(false);
	const hideToggle = card.getByRole("button", {
		name: hideName,
		expanded: true,
	});
	expect(hideToggle.textContent).toBe(hide);
	fireEvent.click(hideToggle);

	expect(original.hidden).toBe(true);
}

function expectNoTranslation(locale: Locale, text: string) {
	const card = cardOf(text);
	expect(card.queryByText(labels[locale].translated)).toBeNull();
	expect(card.queryByRole("button")).toBeNull();
}

test.each(locales)(
	"in %s, a translated Suggestion shows where it comes from and its original on demand, without being selected",
	async (locale) => {
		await openSuggestions(locale);

		expectOriginalToggles(locale);

		expect(
			cardOf(fatherChemo.text).getByRole<HTMLInputElement>("checkbox").checked,
		).toBe(false);
	},
);

test.each(locales)(
	"in %s, an untranslated Suggestion shows no label or toggle",
	async (locale) => {
		await openSuggestions(locale);

		expectNoTranslation(locale, brotherJob.text);
	},
);

test.each(locales)(
	"in %s, a committed Translation keeps its translated text and its original, also after a refresh",
	async (locale) => {
		const batches: string[][] = [];
		await openSuggestions(locale, commitsWithOriginalText(batches));
		for (const box of screen.getAllByRole("checkbox", {
			name: labels[locale].select,
		})) {
			fireEvent.click(box);
		}
		fireEvent.click(
			screen.getByRole("button", { name: labels[locale].commit }),
		);
		await screen.findByText(labels[locale].committed);

		expect(batches).toEqual([
			[brotherJob.intentionId, fatherChemo.intentionId],
		]);
		expectOriginalToggles(locale);
		expectNoTranslation(locale, brotherJob.text);

		cleanup();
		await renderAt("/pray/committed", locale);
		await screen.findByText(labels[locale].committed);

		expectOriginalToggles(locale);
	},
);

test("a Translation committed just before leaving the chat still keeps its translated text", async () => {
	const saved = Promise.withResolvers<void>();
	const { history } = await openSuggestions("en", async (batch) => {
		await saved.promise;
		return commitsWithOriginalText([])(batch);
	});
	fireEvent.click(cardOf(fatherChemo.text).getByRole("checkbox"));
	fireEvent.click(screen.getByRole("button", { name: labels.en.commit }));

	history.back();
	await screen.findByRole("textbox", { name: labels.en.entry });
	await act(() => Bun.sleep(0));
	saved.resolve();
	await screen.findByText(labels.en.committed);

	expectOriginalToggles("en");
});
