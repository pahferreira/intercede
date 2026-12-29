import { afterEach, expect, test } from "bun:test";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderAt } from "../../test/render";

const copy = {
	en: {
		title: "Privacy",
		lead: "What Intercede keeps, for how long, and who else is involved.",
		updated: "Updated",
		onThisPage: "On this page",
		sections: [
			{
				heading: "In short",
				text: [
					"We don’t ask who you are. We don’t store your name, email or IP address with your intention.",
				],
			},
			{
				heading: "What you write",
				text: [
					"Accepted intentions are shown to people who come to pray, and may be translated automatically.",
					"Please don’t include full names or details that identify someone.",
				],
			},
			{
				heading: "How long it stays",
				text: [
					"After 180 days an intention is no longer shown to people praying. We keep its text, and its follow-up link keeps working.",
					"Anyone who has the link can open it.",
				],
			},
			{
				heading: "Automatic checking",
				text: [
					"An AI service run by Amazon in the United States reads every text sent, including ones we don’t accept, and what is written in the chat.",
				],
			},
			{
				heading: "What stays in your browser",
				text: [
					"Your browser keeps:",
					"your language",
					"your recent requests and their codes",
					"the intentions you are praying for",
					"your analytics choice",
					"a visitor cookie that lasts one year",
					"We keep, for 180 days, the history of which intentions this browser was shown and prayed for.",
				],
			},
			{
				heading: "Counting visits",
				text: [
					"We always count visits without cookies, even if you decline analytics.",
					"If you allow it, we also use another cookie to recognise your browser. Analytics never include anything you write.",
					"To change your choice, use Privacy choices.",
				],
			},
			{
				heading: "Who else is involved",
				text: [
					"We use services to host Intercede, block spam, count visits and receive email. The hosting and visit-counting ones are in the United States.",
				],
			},
			{
				heading: "Contact",
				text: ["For privacy questions, write to:"],
			},
		],
		footerLink: "Privacy",
		privacyChoices: "Privacy choices",
	},
	"pt-BR": {
		title: "Privacidade",
		lead: "O que o Intercede guarda, por quanto tempo e quem mais participa.",
		updated: "Atualizado em",
		onThisPage: "Nesta página",
		sections: [
			{
				heading: "Em resumo",
				text: [
					"Não pedimos que você diga quem é. Não guardamos seu nome, e-mail ou endereço IP junto com a sua intenção.",
				],
			},
			{
				heading: "O que você escreve",
				text: [
					"Quando sua intenção é aceita, ela é mostrada a quem vem rezar e pode ser traduzida automaticamente.",
					"Por favor, não inclua nomes completos nem detalhes que identifiquem alguém.",
				],
			},
			{
				heading: "Por quanto tempo fica",
				text: [
					"Depois de 180 dias, a intenção deixa de ser mostrada a quem reza. Nós guardamos o texto, e o link de acompanhamento continua funcionando.",
					"Qualquer pessoa que tenha o link pode abri-lo.",
				],
			},
			{
				heading: "Verificação automática",
				text: [
					"Um serviço de inteligência artificial da Amazon, nos Estados Unidos, lê todo texto enviado, inclusive os que não aceitamos, e também o que é escrito no chat.",
				],
			},
			{
				heading: "O que fica no seu navegador",
				text: [
					"Seu navegador guarda:",
					"o idioma escolhido",
					"seus pedidos recentes e os códigos deles",
					"as intenções pelas quais você está rezando",
					"sua escolha sobre a análise de visitas",
					"um cookie de visitante, que dura um ano",
					"Guardamos por 180 dias o histórico de quais intenções este navegador mostrou e por quais você rezou.",
				],
			},
			{
				heading: "Contagem de visitas",
				text: [
					"Sempre contamos as visitas sem cookies, mesmo se você não permitir a análise.",
					"Se você permitir, também usamos outro cookie para reconhecer seu navegador. A análise nunca inclui nada do que você escreve.",
					"Para mudar sua escolha, use Escolhas de privacidade.",
				],
			},
			{
				heading: "Quem mais participa",
				text: [
					"Usamos serviços para hospedar o Intercede, bloquear spam, contar as visitas e receber e-mails. Os de hospedagem e de contagem de visitas ficam nos Estados Unidos.",
				],
			},
			{
				heading: "Contato",
				text: ["Para dúvidas sobre privacidade, escreva para:"],
			},
		],
		footerLink: "Privacidade",
		privacyChoices: "Escolhas de privacidade",
	},
} as const;

const locales = ["en", "pt-BR"] as const;

const privacyEmail = "contact@useintercede.app";

const sectionIds = [
	"in-short",
	"what-you-write",
	"how-long-it-stays",
	"automatic-checking",
	"your-browser",
	"counting-visits",
	"who-else",
	"contact",
];

const sectionHeight = 400;

const { getBoundingClientRect } = Element.prototype;

function scrollTo(sectionId: string) {
	const top = sectionIds.indexOf(sectionId) * sectionHeight;
	Element.prototype.getBoundingClientRect = function (this: Element) {
		const index = sectionIds.indexOf(this.id);
		return index < 0
			? getBoundingClientRect.call(this)
			: new DOMRect(0, index * sectionHeight - top, 640, sectionHeight);
	};
}

function scrollToEnd() {
	const pageHeight = sectionIds.length * sectionHeight;
	Object.defineProperty(document.documentElement, "scrollHeight", {
		configurable: true,
		get: () => pageHeight,
	});
	Object.defineProperty(window, "scrollY", {
		configurable: true,
		get: () => pageHeight - window.innerHeight,
	});
}

afterEach(() => {
	Element.prototype.getBoundingClientRect = getBoundingClientRect;
	Reflect.deleteProperty(window, "scrollY");
	Reflect.deleteProperty(document.documentElement, "scrollHeight");
	history.replaceState({}, "", "/");
});

test.each(locales)(
	"in %s, /privacy shows the approved privacy copy",
	async (locale) => {
		await renderAt("/privacy", locale);

		expect(
			await screen.findByRole("heading", {
				level: 1,
				name: copy[locale].title,
			}),
		).toBeDefined();
		expect(screen.getByText(copy[locale].lead)).toBeDefined();
		expect(
			screen.getByText((text) => text.startsWith(copy[locale].updated)),
		).toBeDefined();
		for (const section of copy[locale].sections) {
			const region = screen.getByRole("region", { name: section.heading });
			expect(
				within(region).getByRole("heading", {
					level: 2,
					name: section.heading,
				}),
			).toBeDefined();
			for (const text of section.text) {
				expect(
					within(region).getByText(
						(_, element) =>
							element?.textContent === text &&
							!Array.from(element.children).some(
								(child) => child.textContent === text,
							),
					),
				).toBeDefined();
			}
		}
	},
);

test.each(locales)(
	"in %s, the privacy contact is the privacy email as a mail link",
	async (locale) => {
		await renderAt("/privacy", locale);

		const contact = await screen.findByRole("region", {
			name: copy[locale].sections.at(-1)?.heading,
		});
		const email = within(contact).getByRole("link", { name: privacyEmail });
		expect(email.getAttribute("href")).toBe(`mailto:${privacyEmail}`);
	},
);

test.each(locales)(
	"in %s, the page lists its sections and links each one",
	async (locale) => {
		scrollTo("in-short");
		await renderAt("/privacy", locale);

		const contents = await screen.findByRole("navigation", {
			name: copy[locale].onThisPage,
		});
		const links = within(contents).getAllByRole("link");
		expect(links.map((link) => link.textContent)).toEqual(
			copy[locale].sections.map((section) => section.heading),
		);
		for (const link of links) {
			const target = link.getAttribute("href")?.replace("#", "") ?? "";
			expect(document.getElementById(target)?.textContent).toContain(
				link.textContent ?? "",
			);
		}
		expect(links[0]?.getAttribute("aria-current")).toBe("location");
	},
);

test("opened at a section, the list marks that section from the start", async () => {
	scrollTo("contact");
	await renderAt("/privacy#contact", "en");

	const contents = await screen.findByRole("navigation", {
		name: copy.en.onThisPage,
	});
	const current = await within(contents).findByRole("link", {
		current: "location",
	});
	expect(current.textContent).toBe("Contact");
});

test("at the end of the page, the list marks the section the Visitor jumped to", async () => {
	scrollTo("who-else");
	scrollToEnd();
	history.replaceState({}, "", "/privacy#who-else");
	await renderAt("/privacy#who-else", "en");

	const contents = await screen.findByRole("navigation", {
		name: copy.en.onThisPage,
	});
	const current = await within(contents).findByRole("link", {
		current: "location",
	});
	expect(current.textContent).toBe("Who else is involved");
});

test.each(locales)(
	"in %s, the footer of another page links to the privacy page",
	async (locale) => {
		await renderAt("/request-intention", locale);

		const footer = await screen.findByRole("contentinfo");
		fireEvent.click(
			within(footer).getByRole("link", { name: copy[locale].footerLink }),
		);

		expect(
			await screen.findByRole("heading", {
				level: 1,
				name: copy[locale].title,
			}),
		).toBeDefined();
	},
);

test.each(locales)(
	"in %s, the home page's footer links to the privacy page first",
	async (locale) => {
		await renderAt("/", locale);

		const footer = await screen.findByRole("contentinfo");
		const [first] = within(footer)
			.getAllByRole("link")
			.filter((link) => link.getAttribute("href") !== "/");
		expect(first?.textContent).toBe(copy[locale].footerLink);
		fireEvent.click(first as HTMLElement);

		expect(
			await screen.findByRole("heading", {
				level: 1,
				name: copy[locale].title,
			}),
		).toBeDefined();
	},
);
