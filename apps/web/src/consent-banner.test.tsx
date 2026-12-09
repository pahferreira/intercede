import { afterEach, beforeEach, expect, test } from "bun:test";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { forgetPostHog, PostHog } from "../test/posthog-js";
import { renderAt } from "../test/render";
import { initAnalytics } from "./analytics";

const copy = {
	en: {
		message:
			"We count visits anonymously to improve Intercede. May we remember this device between visits? Nothing you write is ever included.",
		allow: "Allow",
		decline: "Don't allow",
		privacyChoices: "Privacy choices",
	},
	"pt-BR": {
		message:
			"Contamos as visitas de forma anônima para melhorar o Intercede. Podemos lembrar este dispositivo entre visitas? Nada do que você escreve é incluído.",
		allow: "Permitir",
		decline: "Não permitir",
		privacyChoices: "Escolhas de privacidade",
	},
} as const;

const locales = ["en", "pt-BR"] as const;

let token = 0;
let posthog: InstanceType<typeof PostHog>;

beforeEach(() => {
	posthog = new PostHog();
	initAnalytics(`phc_banner_${++token}`, posthog);
});

afterEach(() => {
	initAnalytics(undefined, posthog);
	forgetPostHog();
});

async function expectNoBanner() {
	await waitFor(() => {
		expect(screen.queryByRole("region", { name: copy.en.privacyChoices })).toBe(
			null,
		);
	});
}

test.each(locales)(
	"in %s, a Visitor who hasn't answered sees the consent banner with two choices",
	async (locale) => {
		await renderAt("/request-intention", locale);

		const banner = await screen.findByRole("region", {
			name: copy[locale].privacyChoices,
		});
		expect(within(banner).getByText(copy[locale].message)).toBeDefined();
		expect(
			within(banner).getByRole("button", { name: copy[locale].allow }),
		).toBeDefined();
		expect(
			within(banner).getByRole("button", { name: copy[locale].decline }),
		).toBeDefined();
	},
);

test.each(locales)(
	"in %s, the footer offers Privacy choices",
	async (locale) => {
		await renderAt("/request-intention", locale);

		const footer = await screen.findByRole("contentinfo");
		expect(
			within(footer).getByRole("button", {
				name: copy[locale].privacyChoices,
			}),
		).toBeDefined();
	},
);

test("on the home page, Privacy choices sits in the home footer", async () => {
	await renderAt("/", "en");

	const footers = await screen.findAllByRole("contentinfo");
	expect(footers.length).toBe(1);
	expect(
		within(footers[0] as HTMLElement).getByRole("button", {
			name: copy.en.privacyChoices,
		}),
	).toBeDefined();
	expect(
		within(footers[0] as HTMLElement).getByRole("button", {
			name: "Ler em português",
		}),
	).toBeDefined();
});

test("Allow opts in, closes the banner and hands focus to Privacy choices", async () => {
	await renderAt("/request-intention", "en");

	fireEvent.click(await screen.findByRole("button", { name: copy.en.allow }));

	await expectNoBanner();
	expect(posthog.get_explicit_consent_status()).toBe("granted");
	expect(document.activeElement).toBe(
		screen.getByRole("button", { name: copy.en.privacyChoices }),
	);
});

test("Don't allow opts out and closes the banner", async () => {
	await renderAt("/request-intention", "en");

	fireEvent.click(await screen.findByRole("button", { name: copy.en.decline }));

	await expectNoBanner();
	expect(posthog.get_explicit_consent_status()).toBe("denied");
});

test("a Visitor who already answered doesn't see the banner", async () => {
	posthog.opt_out_capturing();
	await renderAt("/request-intention", "en");

	await screen.findByRole("button", { name: copy.en.privacyChoices });
	await expectNoBanner();
});

test("Privacy choices brings the banner back, so a Visitor who allowed can withdraw", async () => {
	posthog.opt_in_capturing();
	const allowedId = posthog.get_distinct_id();
	await renderAt("/request-intention", "en");

	fireEvent.click(
		await screen.findByRole("button", { name: copy.en.privacyChoices }),
	);
	fireEvent.click(await screen.findByRole("button", { name: copy.en.decline }));

	await expectNoBanner();
	expect(posthog.get_explicit_consent_status()).toBe("denied");
	expect(posthog.get_distinct_id()).not.toBe(allowedId);
});

test("without a PostHog key there is no banner and no Privacy choices", async () => {
	initAnalytics(undefined, posthog);
	await renderAt("/request-intention", "en");

	await screen.findByRole("textbox");
	await expectNoBanner();
	expect(screen.queryByRole("button", { name: copy.en.privacyChoices })).toBe(
		null,
	);
});
