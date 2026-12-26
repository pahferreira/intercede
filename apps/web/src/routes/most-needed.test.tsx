import { expect, test } from "bun:test";
import type { MostNeededIntention } from "@intercede/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
	type Commit,
	renderAt,
	type SuggestMostNeeded,
} from "../../test/render";

const intention = (n: number, unattended = false): MostNeededIntention => {
	return {
		intentionId: `0b6f6f8e-3c0e-4a8e-9a43-3f1c2d4b5a6${n}`,
		text: `Intention number ${n}`,
		unattended,
	};
};

const fiveIntentions = [
	intention(1, true),
	intention(2, true),
	intention(3),
	intention(4),
	intention(5),
];

const labels = {
	en: {
		title: "Who needs prayer most",
		intro:
			"These intentions have waited longest for someone to pray for them. Choose the ones you'd like to hold today.",
		list: "Intentions that need prayer most",
		marker: "No one has committed to pray for this yet",
		select: "Commit to pray for this intention",
		commit: "I commit!",
		committed: "You committed to pray for these intentions:",
		failed: "Something went wrong.",
		retry: "Retry",
		searching: "Looking for intentions…",
		thanks: "You're already praying for everyone here. Thank you.",
		pray: "Pray for an intention",
		share: "Share your intention",
		limit:
			"You've searched a lot today. Come back later. Meanwhile, the intentions you committed to are waiting for your prayer.",
	},
	"pt-BR": {
		title: "Quem mais precisa de oração",
		intro:
			"Estas intenções são as que mais esperam por alguém que reze por elas. Escolha as que você quer levar em oração hoje.",
		list: "Intenções que mais precisam de oração",
		marker: "Ninguém se comprometeu a rezar por esta intenção ainda",
		select: "Comprometer-me a rezar por esta intenção",
		commit: "Eu me comprometo!",
		committed: "Você se comprometeu a rezar por estas intenções:",
		failed: "Algo deu errado.",
		retry: "Tentar de novo",
		searching: "Procurando intenções…",
		thanks: "Você já está rezando por todos aqui. Obrigado.",
		pray: "Rezar por uma intenção",
		share: "Compartilhar sua intenção",
		limit:
			"Você já buscou bastante hoje. Volte mais tarde. Enquanto isso, as intenções com que você se comprometeu esperam pela sua oração.",
	},
} as const;

type VisitorLocale = keyof typeof labels;

const suggests = (intentions: MostNeededIntention[]) => {
	const requests: Parameters<SuggestMostNeeded>[0][] = [];
	const suggestMostNeeded: SuggestMostNeeded = async (request) => {
		requests.push(request);
		return { ok: true, value: intentions };
	};
	return { suggestMostNeeded, requests };
};

const openMostNeeded = (
	locale: VisitorLocale,
	suggestMostNeeded: SuggestMostNeeded,
	commit?: Commit,
) => {
	return renderAt(
		"/pray/most-needed",
		locale,
		undefined,
		undefined,
		commit,
		undefined,
		suggestMostNeeded,
	);
};

test.each(["en", "pt-BR"] as const)(
	"in %s, the Most Needed are shown, with the marker only on Unattended ones",
	async (locale) => {
		const { suggestMostNeeded, requests } = suggests(fiveIntentions);
		await openMostNeeded(locale, suggestMostNeeded);

		await screen.findByRole("list", { name: labels[locale].list });
		expect(
			screen.getByRole("heading", { level: 1, name: labels[locale].title }),
		).toBeDefined();
		expect(screen.getByText(labels[locale].intro)).toBeDefined();
		expect(
			screen
				.getAllByRole("article")
				.map((card) => card.textContent?.includes(labels[locale].marker)),
		).toEqual([true, true, false, false, false]);
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(requests.map((request) => request.language)).toEqual([
			locale === "en" ? "en" : "pt",
		]);
	},
);

test.each(["en", "pt-BR"] as const)(
	"in %s, committing to the selected ones lands on the confirmation",
	async (locale) => {
		const batches: string[][] = [];
		const commit: Commit = async ({ intentionIds }) => {
			batches.push(intentionIds);
			return {
				ok: true,
				value: fiveIntentions.filter((shown) =>
					intentionIds.includes(shown.intentionId),
				),
			};
		};
		const { history } = await openMostNeeded(
			locale,
			suggests(fiveIntentions).suggestMostNeeded,
			commit,
		);
		const boxes = await screen.findAllByRole("checkbox", {
			name: labels[locale].select,
		});
		expect(
			screen.queryByRole("button", { name: labels[locale].commit }),
		).toBeNull();

		fireEvent.click(boxes[0] as HTMLElement);
		fireEvent.click(boxes[2] as HTMLElement);
		fireEvent.click(
			screen.getByRole("button", { name: labels[locale].commit }),
		);

		expect(await screen.findByText(labels[locale].committed)).toBeDefined();
		expect(history.location.pathname).toBe("/pray/committed");
		expect(batches).toEqual([
			[intention(1).intentionId, intention(3).intentionId],
		]);
	},
);

test.each(["en", "pt-BR"] as const)(
	"in %s, a failure offers Retry, which loads and then shows the Intentions",
	async (locale) => {
		const answered =
			Promise.withResolvers<Awaited<ReturnType<SuggestMostNeeded>>>();
		let fails = true;
		await openMostNeeded(locale, async () => {
			if (fails) {
				fails = false;
				throw new Error("database unreachable");
			}
			return answered.promise;
		});

		expect(await screen.findByText(labels[locale].failed)).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: labels[locale].retry }));

		expect(await screen.findByText(labels[locale].searching)).toBeDefined();
		expect(screen.queryByText(labels[locale].failed)).toBeNull();
		answered.resolve({ ok: true, value: fiveIntentions });
		expect(await screen.findByText("Intention number 1")).toBeDefined();
		expect(screen.queryByText(labels[locale].failed)).toBeNull();
	},
);

test("switching the Locale brings the Intentions of the other Language, with nothing selected", async () => {
	await openMostNeeded("en", async ({ language }) => {
		return {
			ok: true,
			value:
				language === "en"
					? [{ ...intention(1), text: "For my brother's new job" }]
					: [{ ...intention(2), text: "Pela prova da minha irmã" }],
		};
	});
	fireEvent.click(await screen.findByRole("checkbox"));
	expect(screen.getByRole("button", { name: labels.en.commit })).toBeDefined();

	fireEvent.click(screen.getByRole("button", { name: /PT|Português/ }));

	expect(await screen.findByText("Pela prova da minha irmã")).toBeDefined();
	await waitFor(() => {
		expect(screen.queryByText("For my brother's new job")).toBeNull();
	});
	expect(
		screen.queryByRole("button", { name: labels["pt-BR"].commit }),
	).toBeNull();
});

test.each(["en", "pt-BR"] as const)(
	"in %s, fewer than 5 are shown as they are, with nothing added",
	async (locale) => {
		await openMostNeeded(
			locale,
			suggests([intention(1, true), intention(2)]).suggestMostNeeded,
		);

		await screen.findByRole("list", { name: labels[locale].list });
		expect(screen.getAllByRole("article")).toHaveLength(2);
		expect(screen.getByText(labels[locale].intro)).toBeDefined();
		expect(screen.queryByText(labels[locale].thanks)).toBeNull();
		expect(
			screen.queryByRole("link", { name: labels[locale].pray }),
		).toBeNull();
		expect(
			screen.queryByRole("link", { name: labels[locale].share }),
		).toBeNull();
	},
);

test.each(["en", "pt-BR"] as const)(
	"in %s, with nothing left, the Intercessor is thanked and offered two ways on",
	async (locale) => {
		await openMostNeeded(locale, suggests([]).suggestMostNeeded);

		expect(await screen.findByText(labels[locale].thanks)).toBeDefined();
		expect(
			screen.getByRole("heading", { level: 1, name: labels[locale].title }),
		).toBeDefined();
		expect(screen.queryByText(labels[locale].intro)).toBeNull();
		expect(screen.queryByRole("article")).toBeNull();
		expect(
			screen
				.getByRole("link", { name: labels[locale].pray })
				.getAttribute("href"),
		).toBe("/pray");
		expect(
			screen
				.getByRole("link", { name: labels[locale].share })
				.getAttribute("href"),
		).toBe("/request-intention");
	},
);

test.each(["en", "pt-BR"] as const)(
	"in %s, over the limit, the Intercessor is told to come back later",
	async (locale) => {
		await openMostNeeded(locale, async () => {
			return { ok: false, error: { kind: "limit_reached" } };
		});

		expect(await screen.findByText(labels[locale].limit)).toBeDefined();
		expect(screen.queryByText(labels[locale].intro)).toBeNull();
		expect(screen.queryByText(labels[locale].thanks)).toBeNull();
		expect(screen.queryByText(labels[locale].failed)).toBeNull();
		expect(
			screen.queryByRole("button", { name: labels[locale].retry }),
		).toBeNull();
	},
);
