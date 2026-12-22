import { afterEach, beforeEach, expect, test } from "bun:test";
import { fireEvent, screen, within } from "@testing-library/react";
import { FakePostHog } from "../../test/posthog";
import { renderAt, type SuggestMostNeeded } from "../../test/render";
import { initAnalytics } from "../analytics";
import { rememberSubmitted } from "../submit-gate";

const copy = {
	en: {
		tagline: "One candle lights another.",
		description:
			"Where faith is shared and intentions are answered. A place to entrust your most personal requests, and to make a difference in the intentions of people you have never met.",
		request: "Share your intention",
		pray: "Pray for an intention",
		mostNeeded: "See who needs prayer most",
		submitHeading: "Share your intention",
		entry: "What would you like to pray for today?",
	},
	"pt-BR": {
		tagline: "Uma vela acende a outra.",
		description:
			"Onde a fé é compartilhada e as intenções são alcançadas. Um lugar para confiar seus pedidos mais íntimos e fazer a diferença nas intenções de quem você nunca conheceu.",
		request: "Compartilhar sua intenção",
		pray: "Rezar por uma intenção",
		mostNeeded: "Ver quem mais precisa de oração",
		submitHeading: "Compartilhe sua intenção",
		entry: "Pelo que você quer interceder hoje?",
	},
} as const;

const locales = ["en", "pt-BR"] as const;

const heroDoor = async (name: string) => {
	const [door] = await screen.findAllByRole("link", { name });
	return door as HTMLElement;
};

let posthog = new FakePostHog();

beforeEach(() => {
	posthog = new FakePostHog();
	initAnalytics("phc_test", posthog);
});

afterEach(() => {
	initAnalytics(undefined, posthog);
});

test("viewing / is counted once as home_viewed with no properties", async () => {
	await renderAt("/", "en");

	expect(
		await screen.findByRole("heading", { level: 1, name: "Intercede" }),
	).toBeDefined();
	expect(posthog.events).toEqual([{ event: "home_viewed", properties: {} }]);
});

test("opening the submit form from / counts the landing, the door and the form separately", async () => {
	await renderAt("/", "en");

	fireEvent.click(await heroDoor(copy.en.request));

	expect(
		await screen.findByRole("textbox", { name: copy.en.submitHeading }),
	).toBeDefined();
	expect(posthog.events.map(({ event }) => event)).toEqual([
		"home_viewed",
		"home_door_clicked",
		"submit_viewed",
	]);
});

test.each(locales)(
	"in %s, / shows the home hero with both doors",
	async (locale) => {
		await renderAt("/", locale);

		expect(
			await screen.findByRole("heading", { level: 1, name: "Intercede" }),
		).toBeDefined();
		expect(screen.getAllByText(copy[locale].tagline)[0]).toBeDefined();
		expect(
			screen.getByText(
				(_, element) => element?.textContent === copy[locale].description,
				{ selector: "p" },
			),
		).toBeDefined();
		expect(
			screen.getAllByRole("link", { name: copy[locale].request })[0],
		).toBeDefined();
		expect(
			screen.getAllByRole("link", { name: copy[locale].pray })[0],
		).toBeDefined();
	},
);

test.each(locales)(
	"in %s, / still shows the home hero right after a submission",
	async (locale) => {
		rememberSubmitted();
		localStorage.setItem("intercede.submittedOrSkippedAt", String(Date.now()));

		await renderAt("/", locale);

		expect(await heroDoor(copy[locale].request)).toBeDefined();
		expect(screen.queryByRole("textbox")).toBeNull();
	},
);

test.each(locales)(
	"in %s, Share your intention opens the submit form",
	async (locale) => {
		const { history } = await renderAt("/", locale);

		fireEvent.click(await heroDoor(copy[locale].request));

		expect(
			await screen.findByRole("textbox", { name: copy[locale].submitHeading }),
		).toBeDefined();
		expect(history.location.pathname).toBe("/request-intention");
	},
);

test.each(locales)(
	"in %s, Pray for an intention opens /pray",
	async (locale) => {
		const { history } = await renderAt("/", locale);

		fireEvent.click(await heroDoor(copy[locale].pray));

		expect(
			await screen.findByRole("textbox", { name: copy[locale].entry }),
		).toBeDefined();
		expect(history.location.pathname).toBe("/pray");
	},
);

test.each(["/request-intention", "/pray", "/"])(
	"the Intercede logo on %s opens the home page",
	async (path) => {
		const { history } = await renderAt(path, "en");
		const header = await screen.findByRole("banner");

		fireEvent.click(within(header).getByRole("link", { name: "Intercede" }));

		expect(await heroDoor(copy.en.request)).toBeDefined();
		expect(history.location.pathname).toBe("/");
	},
);

const page = {
	en: {
		sections: [
			"Our motivation",
			"Our mission",
			"Need prayer?",
			"Want to pray for someone?",
			"Who needs prayer most",
			"Why you can trust it",
		],
		paragraphs: [
			"Saint Francis of Assisi saw a brother in every person and in all of creation. Praying for someone you have never met is living that brotherhood as a pure gift: you don't know who you are praying for, and no one owes you anything in return. Prayer is a gift, not an exchange of favors. Through it we reach heaven, and bring it down to earth.",
			'As one candle lights another, may your sincere prayer set the world on fire with love, and make us, the Church, "of one heart and mind" (Acts 4:32).',
			"Since Abraham, intercession — asking on behalf of another — has been characteristic of a heart attuned to God's mercy. In the age of the Church, Christian intercession participates in Christ's, as an expression of the communion of saints. In intercession, he who prays looks 'not only to his own interests, but also to the interests of others,' even to the point of praying for those who do him harm.",
			"Intercede brings together those who need prayer and those who want to pray for someone. No names, no sign-up, nothing in return: only prayer, with purpose, freely offered, so that no intention is left without someone to pray for it.",
			"Write your intention and entrust it to God, knowing that others can intercede for you. In the Church, a prayer request is called an intention.",
			"Share what's on your heart today and what you want to intercede for, and receive the intentions of people who need prayer.",
			"Some intentions are still waiting for someone to pray for them. No need to write anything: see the ones that need prayer most right now.",
			"Independent: Intercede is an independent Catholic lay initiative, not linked to any parish or diocese. These are not Mass intentions.",
			"First of all, then, I ask that supplications, prayers, petitions, and thanksgivings be offered for everyone, for kings and for all in authority, that we may lead a quiet and tranquil life in all devotion and dignity.",
			"Therefore, confess your sins to one another and pray for one another, that you may be healed. The fervent prayer of a righteous person is very powerful.",
		],
		askSteps: [
			"Write your intention without saying who you are. Use initials instead of names.",
			"It's checked, then published for intercessors, to keep every intention private and its wording appropriate.",
			"Keep your private link and see how many people have committed to pray for it.",
		],
		praySteps: [
			"Say what you want to pray for today.",
			"Receive intentions from people who need prayer.",
			"Commit to pray for the ones that touch your heart.",
		],
		trust: [
			"No account: you don't need to sign up.",
			"Anonymous: no one knows who asked or who prayed.",
			"Checked: every intention is checked automatically before it is published.",
			"Nothing kept: what you type when looking for intentions is not stored.",
		],
		citations: [
			"Catechism of the Catholic Church, §2635",
			"1 Timothy 2:1-2",
			"James 5:16",
		],
		otherLanguage: "Ler em português",
	},
	"pt-BR": {
		sections: [
			"Motivação",
			"Missão",
			"Precisa de oração?",
			"Quer rezar por alguém?",
			"Quem mais precisa de oração",
			"Confiança",
		],
		paragraphs: [
			"São Francisco de Assis via em cada pessoa, e em toda a criação, um irmão. Rezar por alguém que você nunca conheceu é viver essa fraternidade na gratuidade plena: você não sabe por quem reza, e ninguém lhe deve nada em troca. A oração é dom, não troca de favores. Por ela tocamos o céu, e o trazemos para a Terra.",
			'Como uma vela que acende a outra, que a sua oração sincera incendeie o mundo de amor, e faça de nós, Igreja, "um só coração e uma só alma" (At 4,32).',
			"Interceder, pedir em favor de outro, desde Abraão, é próprio de um coração que está em consonância com a misericórdia de Deus. No tempo da Igreja, a intercessão cristã participa da de Cristo; é a expressão da comunhão dos santos. Na intercessão, aquele que ora 'não procura seus próprios interesses, mas pensa sobretudo nos dos outros' (Fl 2,4) e reza por aqueles que lhe fazem mal.",
			"O Intercede une quem precisa de oração a quem deseja rezar por alguém. Sem nomes, sem cadastro, sem nada em troca: só oração, com propósito, oferecida de graça, para que nenhuma intenção fique sem alguém que reze por ela.",
			"Escreva sua intenção e confie a Deus na certeza de que outros podem interceder por você. Na Igreja, um pedido de oração se chama intenção.",
			"Partilhe o que está no seu coração hoje, pelo que você deseja interceder e receba intenções de pessoas que precisam de oração.",
			"Algumas intenções ainda esperam por alguém que reze por elas. Não precisa escrever nada: veja as que mais precisam de oração agora.",
			"Independente: o Intercede é uma iniciativa leiga católica, sem vínculo com paróquia ou diocese. Não são intenções de Missa.",
			"Recomendo-te, pois, antes de tudo, que se façam súplicas, orações, petições e ações de graças por todos os homens, pelos reis e por todos os que estão constituídos em dignidade, para que levemos uma vida sossegada e tranquila, em toda piedade e honestidade.",
			"Confessem mutuamente os próprios pecados e rezem uns pelos outros, para serem curados. A oração do justo, feita com insistência, tem muita força.",
		],
		askSteps: [
			"Escreva sua intenção sem se identificar. Use iniciais no lugar de nomes.",
			"Ela é verificada e publicada para os intercessores. Garantindo privacidade e linguagem adequada para cada intenção.",
			"Guarde seu link privado e veja quantas pessoas se comprometeram a rezar por ela.",
		],
		praySteps: [
			"Diga pelo que você quer rezar hoje.",
			"Receba intenções de pessoas que precisam de oração.",
			"Comprometa-se a rezar pelas que tocarem seu coração.",
		],
		trust: [
			"Sem contas: você não precisa se cadastrar.",
			"Anônimo: ninguém sabe quem pediu nem quem rezou.",
			"Verificado: cada intenção é verificada automaticamente antes de ser publicada.",
			"Nada guardado: o que você escreve ao procurar intenções não é armazenado.",
		],
		citations: ["Catecismo da Igreja Católica, §2635", "1Tm 2,1-2", "Tg 5,16"],
		otherLanguage: "Read in English",
	},
} as const;

const otherLocale = { en: "pt-BR", "pt-BR": "en" } as const;

const paragraph = (text: string) => {
	return screen.getByText((_, element) => element?.textContent === text, {
		selector: "p",
	});
};

test.each(locales)(
	"in %s, the home page shows its sections in order",
	async (locale) => {
		await renderAt("/", locale);

		await screen.findByRole("heading", { level: 1, name: "Intercede" });
		expect(
			screen
				.getAllByRole("heading", { level: 2 })
				.map((heading) => heading.textContent),
		).toEqual([...page[locale].sections]);
	},
);

test.each(locales)(
	"in %s, the home page shows the motivation, mission, steps, trust and closing copy",
	async (locale) => {
		await renderAt("/", locale);
		await screen.findByRole("heading", { level: 1, name: "Intercede" });

		for (const text of page[locale].paragraphs) {
			expect(paragraph(text)).toBeDefined();
		}
		const [ask, pray] = screen.getAllByRole("list").slice(0, 2);
		expect(
			within(ask as HTMLElement)
				.getAllByRole("listitem")
				.map((item) => item.textContent),
		).toEqual(
			page[locale].askSteps.map((step, index) => `${index + 1}${step}`),
		);
		expect(
			within(pray as HTMLElement)
				.getAllByRole("listitem")
				.map((item) => item.textContent),
		).toEqual(
			page[locale].praySteps.map((step, index) => `${index + 1}${step}`),
		);
		const trust = screen.getByRole("region", {
			name: page[locale].sections[5],
		});
		expect(
			within(trust)
				.getAllByRole("listitem")
				.map((item) => item.textContent),
		).toEqual([...page[locale].trust]);
		for (const citation of page[locale].citations) {
			expect(screen.getByText(citation)).toBeDefined();
		}
	},
);

test.each(locales)(
	"in %s, the Catechism citation links to the text on vatican.va",
	async (locale) => {
		await renderAt("/", locale);

		const citation = await screen.findByRole("link", {
			name: new RegExp(page[locale].citations[0]),
		});

		expect(citation.getAttribute("href")).toStartWith(
			"https://www.vatican.va/",
		);
	},
);

test.each(
	locales.flatMap((locale) => [
		{ locale, door: "request" as const, position: 1 },
		{ locale, door: "request" as const, position: 2 },
		{ locale, door: "pray" as const, position: 1 },
		{ locale, door: "pray" as const, position: 2 },
	]),
)(
	"in $locale, the $door door at position $position opens its screen",
	async ({ locale, door, position }) => {
		const { history } = await renderAt("/", locale);
		const name = door === "request" ? copy[locale].request : copy[locale].pray;
		await screen.findByRole("heading", { level: 1, name: "Intercede" });

		const doors = screen.getAllByRole("link", { name });
		expect(doors).toHaveLength(3);
		fireEvent.click(doors[position] as HTMLElement);

		if (door === "request") {
			expect(await screen.findByRole("textbox")).toBeDefined();
			expect(history.location.pathname).toBe("/request-intention");
		} else {
			expect(
				await screen.findByRole("textbox", { name: copy[locale].entry }),
			).toBeDefined();
			expect(history.location.pathname).toBe("/pray");
		}
	},
);

test.each(locales)(
	"in %s, the footer link switches the home page to the other language",
	async (locale) => {
		await renderAt("/", locale);
		const footer = await screen.findByRole("contentinfo");

		fireEvent.click(
			within(footer).getByRole("button", {
				name: page[locale].otherLanguage,
			}),
		);

		expect(
			await screen.findByRole("heading", {
				name: page[otherLocale[locale]].sections[0],
			}),
		).toBeDefined();
		expect(
			within(footer).getByRole("button", {
				name: page[otherLocale[locale]].otherLanguage,
			}),
		).toBeDefined();
	},
);

test("the header language toggle still switches the home page", async () => {
	await renderAt("/", "en");
	const header = await screen.findByRole("banner");

	fireEvent.click(within(header).getByRole("button", { name: "Português" }));

	expect(
		await screen.findByRole("heading", { name: page["pt-BR"].sections[2] }),
	).toBeDefined();
	expect(screen.getAllByText(copy["pt-BR"].tagline)[0]).toBeDefined();
});

test.each(
	locales.flatMap((locale) =>
		(["request", "pray"] as const).flatMap((door) =>
			(["hero", "section", "closing"] as const).map((position, index) => ({
				locale,
				door,
				position,
				index,
			})),
		),
	),
)(
	"in $locale, clicking the $door door in the $position counts home_door_clicked",
	async ({ locale, door, position, index }) => {
		await renderAt("/", locale);
		const name = door === "request" ? copy[locale].request : copy[locale].pray;
		await screen.findByRole("heading", { level: 1, name: "Intercede" });

		fireEvent.click(
			screen.getAllByRole("link", { name })[index] as HTMLElement,
		);

		expect(posthog.events).toContainEqual({
			event: "home_door_clicked",
			properties: { door, position },
		});
		expect(
			posthog.events.filter(({ event }) => event === "home_door_clicked"),
		).toHaveLength(1);
	},
);

test.each(locales)(
	"in %s, the Most Needed band has one door, counted once, and shows no Intentions",
	async (locale) => {
		const suggestMostNeeded: SuggestMostNeeded = async () => {
			return { ok: true, value: [] };
		};
		const { history } = await renderAt(
			"/",
			locale,
			undefined,
			undefined,
			undefined,
			undefined,
			suggestMostNeeded,
		);
		const band = await screen.findByRole("region", {
			name: page[locale].sections[4],
		});
		expect(within(band).queryByRole("article")).toBeNull();
		const doors = within(band).getAllByRole("link");
		expect(doors.map((door) => door.textContent)).toEqual([
			copy[locale].mostNeeded,
		]);

		fireEvent.click(doors[0] as HTMLElement);

		expect(
			await screen.findByRole("heading", {
				level: 1,
				name: page[locale].sections[4],
			}),
		).toBeDefined();
		expect(history.location.pathname).toBe("/pray/most-needed");
		expect(
			posthog.events.filter(({ event }) => event === "home_door_clicked"),
		).toEqual([
			{
				event: "home_door_clicked",
				properties: { door: "most-needed", position: "section" },
			},
		]);
	},
);
