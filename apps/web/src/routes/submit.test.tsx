import { afterEach, beforeEach, expect, test } from "bun:test";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { goOffline, goOnline } from "../../test/network";
import { pendingConsent } from "../../test/posthog";
import { renderAt, type SubmitIntention } from "../../test/render";
import { installTurnstile } from "../../test/turnstile";
import { initAnalytics } from "../analytics";

const entryLabel = "What would you like to pray for today?";

let events: { event: string; properties: unknown }[] = [];
const posthog = {
	...pendingConsent,
	init: () => {},
	capture: (event: string, properties: unknown) => {
		events.push({ event, properties });
	},
};

beforeEach(() => {
	events = [];
	initAnalytics("phc_test", posthog);
});

afterEach(() => {
	initAnalytics(undefined, posthog);
});

const eventNames = () => events.map(({ event }) => event);

const published = { code: "INT-7K3QD" };

const publishes: SubmitIntention = async () => {
	return {
		ok: true,
		value: published,
	};
};

const rejects =
	(...reasons: ("spam" | "abuse" | "personal_data" | "off_topic")[]) =>
	async () => {
		return {
			ok: false as const,
			error: { kind: "rejected" as const, reasons },
		};
	};

const textbox = () => screen.getByRole("textbox") as HTMLTextAreaElement;

async function write(text: string) {
	const field = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
	fireEvent.change(field, { target: { value: text } });
}

test("the Submit screen is shown and counted as viewed", async () => {
	await renderAt("/request-intention", "en");

	expect(
		await screen.findByRole("textbox", {
			name: "Share your intention",
		}),
	).toBeDefined();
	expect(eventNames()).toEqual(["submit_viewed"]);
});

test.each([
	{
		locale: "en",
		title: "Share your intention",
		tagline: "A place where you can share your faith around the world",
		prayForOthers: "Pray for Others",
		submit: "Submit",
	},
	{
		locale: "pt-BR",
		title: "Compartilhe sua intenção",
		tagline: "Um lugar para compartilhar sua fé com o mundo todo",
		prayForOthers: "Rezar pelos Outros",
		submit: "Enviar",
	},
] as const)(
	"in $locale, the Submit screen opens like /pray: the Intercede hero, then its title on the field",
	async ({ locale, title, tagline, prayForOthers, submit }) => {
		await renderAt("/request-intention", locale);

		expect(await screen.findByRole("textbox", { name: title })).toBeDefined();
		expect(
			screen.getByRole("heading", { level: 1, name: "Intercede" }),
		).toBeDefined();
		expect(screen.getByText(tagline)).toBeDefined();
		expect(screen.getByRole("link", { name: prayForOthers })).toBeDefined();
		expect(screen.getByRole("button", { name: submit })).toBeDefined();
	},
);

test("Submit stays disabled until the text has 10 characters", async () => {
	await renderAt("/request-intention", "en");

	await write("   too short   ");
	expect(
		(screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);

	await write("For my brother's new job");
	expect(
		(screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement)
			.disabled,
	).toBe(false);
});

test("offline, the banner shows and Submit is disabled until back online", async () => {
	await renderAt("/request-intention", "en");
	await write("For my brother's new job");
	const submit = () => {
		return screen.getByRole<HTMLButtonElement>("button", { name: "Submit" });
	};

	goOffline();

	expect(
		await screen.findByText(
			"You're offline. Sending and committing will come back when you reconnect.",
		),
	).toBeDefined();
	expect(submit().disabled).toBe(true);

	goOnline();

	expect(submit().disabled).toBe(false);
});

test("the text is locked while moderation runs", async () => {
	const moderation = Promise.withResolvers<void>();
	await renderAt("/request-intention", "en", async () => {
		await moderation.promise;
		return { ok: true, value: published };
	});
	await write("For my brother's new job");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	expect(
		await screen.findByRole("button", { name: "Submitting…" }),
	).toBeDefined();
	expect(textbox().readOnly).toBe(true);
	moderation.resolve();
	expect(
		await screen.findByRole("textbox", { name: entryLabel }),
	).toBeDefined();
});

test("a published Intention goes to /pray and is counted", async () => {
	const submitted: { text: string; turnstileToken: string }[] = [];
	await renderAt(
		"/request-intention",
		"en",
		async ({ text, turnstileToken }) => {
			submitted.push({ text, turnstileToken });
			return { ok: true, value: published };
		},
	);
	await write("For my brother's new job");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	expect(
		await screen.findByRole("textbox", { name: entryLabel }),
	).toBeDefined();
	expect(submitted).toEqual([
		{
			text: "For my brother's new job",
			turnstileToken: "turnstile-token-1",
		},
	]);
	expect(eventNames()).toEqual(["submit_viewed", "prayer_request_submitted"]);
});

test.each([
	[
		"en",
		"Submit",
		"Your intention can't be published yet:",
		"Use only a first name or initials, and leave out contact details.",
		"Keep it respectful: leave out insults and offensive language.",
	],
	[
		"pt-BR",
		"Enviar",
		"Sua intenção ainda não pode ser publicada:",
		"Use apenas o primeiro nome ou as iniciais, e não inclua dados de contato.",
		"Mantenha o respeito: não use insultos nem linguagem ofensiva.",
	],
] as const)(
	"a rejection in %s shows its reasons as hints and keeps the text",
	async (locale, submit, intro, personalDataHint, abuseHint) => {
		await renderAt(
			"/request-intention",
			locale,
			rejects("personal_data", "abuse"),
		);
		await write("Pray for John Smith, 555-0100");

		fireEvent.click(screen.getByRole("button", { name: submit }));

		expect(await screen.findByText(personalDataHint)).toBeDefined();
		expect(screen.getByText(intro)).toBeDefined();
		expect(screen.getByText(abuseHint)).toBeDefined();
		expect(textbox().value).toBe("Pray for John Smith, 555-0100");
		expect(textbox().readOnly).toBe(false);
	},
);

test.each([
	["spam", "Leave out links, ads and repeated text."],
	["off_topic", "Share something you'd like others to pray for."],
] as const)("a %s rejection has its own hint", async (reason, hint) => {
	await renderAt("/request-intention", "en", rejects(reason));
	await write("Buy cheap watches at example.com");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	expect(await screen.findByText(hint)).toBeDefined();
});

test("each rejection reason is counted, never the text", async () => {
	await renderAt("/request-intention", "en", rejects("personal_data", "spam"));
	await write("Pray for John Smith, 555-0100");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	await screen.findByText("Leave out links, ads and repeated text.");

	expect(events).toEqual([
		{ event: "submit_viewed", properties: {} },
		{
			event: "prayer_request_rejected",
			properties: { reason: "personal_data" },
		},
		{ event: "prayer_request_rejected", properties: { reason: "spam" } },
	]);
});

test.each([
	[
		"en",
		"Submit",
		"We couldn't check your intention right now. Please try again in a moment.",
	],
	[
		"pt-BR",
		"Enviar",
		"Não conseguimos verificar sua intenção agora. Tente novamente em instantes.",
	],
] as const)(
	"an unavailable moderation in %s asks to try again and keeps the text",
	async (locale, submit, message) => {
		await renderAt("/request-intention", locale, async () => ({
			ok: false,
			error: { kind: "moderation_unavailable" },
		}));
		await write("For my brother's new job");

		fireEvent.click(screen.getByRole("button", { name: submit }));

		expect(await screen.findByText(message)).toBeDefined();
		expect(textbox().value).toBe("For my brother's new job");
	},
);

test.each([
	["en", "Pray for Others", "Ask for prayer", "Share your intention"],
	["pt-BR", "Rezar pelos Outros", "Pedir oração", "Compartilhe sua intenção"],
] as const)(
	"in %s, 'Pray for Others' opens /pray, records nothing, and Ask for prayer comes back",
	async (locale, prayForOthers, ask, heading) => {
		const { history } = await renderAt("/request-intention", locale);

		fireEvent.click(await screen.findByRole("link", { name: prayForOthers }));

		await screen.findByRole("textbox");
		expect(history.location.pathname).toBe("/pray");
		expect(eventNames()).toEqual(["submit_viewed"]);
		expect(localStorage.getItem("intercede.submittedAt")).toBeNull();

		fireEvent.click(await screen.findByRole("link", { name: ask }));

		expect(await screen.findByRole("textbox", { name: heading })).toBeDefined();
		expect(history.location.pathname).toBe("/request-intention");
	},
);

test("after a submit, /request-intention still shows the form", async () => {
	const first = await renderAt("/request-intention", "en", publishes);
	await write("For my brother's new job");
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	await screen.findByRole("textbox", { name: entryLabel });
	first.unmount();

	await renderAt("/request-intention", "en");

	expect(
		await screen.findByRole("textbox", { name: "Share your intention" }),
	).toBeDefined();
});

test("each submission asks Turnstile for a fresh token", async () => {
	const tokens: string[] = [];
	await renderAt("/request-intention", "en", async ({ turnstileToken }) => {
		tokens.push(turnstileToken);
		return { ok: false, error: { kind: "rejected", reasons: ["spam"] } };
	});
	await write("Buy cheap watches at example.com");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	await screen.findByText("Leave out links, ads and repeated text.");
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	await waitFor(() =>
		expect(tokens).toEqual(["turnstile-token-1", "turnstile-token-2"]),
	);
});

test.each([
	["en", "Submit", "Couldn't verify, try again."],
	["pt-BR", "Enviar", "Não foi possível verificar. Tente novamente."],
] as const)(
	"a failed Turnstile check on the server in %s asks to try again and keeps the text",
	async (locale, submit, message) => {
		await renderAt("/request-intention", locale, async () => ({
			ok: false,
			error: { kind: "verification_failed" },
		}));
		await write("For my brother's new job");

		fireEvent.click(screen.getByRole("button", { name: submit }));

		expect(await screen.findByText(message)).toBeDefined();
		expect(textbox().value).toBe("For my brother's new job");
		expect(textbox().readOnly).toBe(false);
	},
);

test("a Turnstile challenge that fails in the browser asks to try again without submitting", async () => {
	installTurnstile().passes = false;
	await renderAt("/request-intention", "en");
	await write("For my brother's new job");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	expect(await screen.findByText("Couldn't verify, try again.")).toBeDefined();
	expect(textbox().value).toBe("For my brother's new job");
});

test.each([
	[
		"en",
		"Submit",
		"Pray for Others",
		entryLabel,
		"You've reached today's limit for intentions. Come back tomorrow, or pray for others instead.",
	],
	[
		"pt-BR",
		"Enviar",
		"Rezar pelos Outros",
		"Pelo que você quer interceder hoje?",
		"Você atingiu o limite de intenções de hoje. Volte amanhã ou vá rezar pelos outros.",
	],
] as const)(
	"a reached submission limit in %s is shown inline and Skip still works",
	async (locale, submit, skip, entry, message) => {
		await renderAt("/request-intention", locale, async () => ({
			ok: false,
			error: { kind: "limit_reached" },
		}));
		await write("For my brother's new job");

		fireEvent.click(screen.getByRole("button", { name: submit }));
		expect(await screen.findByText(message)).toBeDefined();
		expect(textbox().value).toBe("For my brother's new job");

		fireEvent.click(screen.getByRole("link", { name: skip }));

		expect(await screen.findByRole("textbox", { name: entry })).toBeDefined();
	},
);

test.each(["timeout", "unsupported"] as const)(
	"a Turnstile challenge that ends in %s asks to try again",
	async (ending) => {
		installTurnstile().ending = ending;
		await renderAt("/request-intention", "en");
		await write("For my brother's new job");

		fireEvent.click(screen.getByRole("button", { name: "Submit" }));

		expect(
			await screen.findByText("Couldn't verify, try again."),
		).toBeDefined();
		expect(textbox().readOnly).toBe(false);
	},
);

test("Turnstile that failed to load is loaded again on the next try", async () => {
	window.turnstile = undefined;
	await renderAt("/request-intention", "en", publishes);
	await write("For my brother's new job");

	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	expect(await screen.findByText("Couldn't verify, try again.")).toBeDefined();
	installTurnstile();
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));

	expect(
		await screen.findByRole("textbox", { name: entryLabel }),
	).toBeDefined();
});
