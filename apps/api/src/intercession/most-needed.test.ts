import { expect, test } from "bun:test";
import { createTestApp } from "../../test/app";
import { testDatabase } from "../../test/database";
import type { Language } from "../intentions";
import { putInCatalog } from "./adapters/persistence/catalog-store";
import { recordCommitments } from "./adapters/persistence/commitment-store";
import { suggestions } from "./adapters/persistence/schema";
import { embeddingDimensions } from "./application/embed";
import type { MostNeededIntention } from "./domain/presentation";

const anotherVisitor = "8a1b6c4d-3e2f-4a5b-9c7d-1f0e2d3c4b5a";
const visitor = "5d0c2a8e-7b1f-4c3e-9a6d-2f4b8c1e0a37";

const daysAgo = (days: number) => {
	return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
};

type PublishedOptions = {
	daysOld?: number;
	commitments?: number;
	language?: Language;
};

const published = async (
	text: string,
	{ daysOld = 1, commitments = 0, language = "en" }: PublishedOptions = {},
) => {
	const intentionId = crypto.randomUUID();
	await putInCatalog(testDatabase(), {
		intentionId,
		text,
		language,
		original: true,
		embedding: Array.from({ length: embeddingDimensions }, () => 0.1),
		publishedAt: daysAgo(daysOld),
	});
	for (let count = 0; count < commitments; count++) {
		await recordCommitments(testDatabase(), {
			visitorId: crypto.randomUUID(),
			intentionIds: [intentionId],
		});
	}
	return intentionId;
};

type TranslatedOptions = { daysOld?: number; commitments?: number };

const translated = async (
	original: string,
	translation: string,
	{ daysOld = 1, commitments = 0 }: TranslatedOptions = {},
) => {
	const intentionId = await published(original, {
		daysOld,
		commitments,
		language: "pt",
	});
	await putInCatalog(testDatabase(), {
		intentionId,
		text: translation,
		language: "en",
		original: false,
		embedding: Array.from({ length: embeddingDimensions }, () => 0.2),
		publishedAt: daysAgo(daysOld),
	});
	return intentionId;
};

const post = (path: string, body: unknown, visitorId = visitor) => {
	return createTestApp().request(path, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			cookie: `intercede_visitor=${visitorId}`,
		},
		body: JSON.stringify(body),
	});
};

const askMostNeeded = (locale = "en", visitorId = visitor) => {
	return post("/api/most-needed", { locale }, visitorId);
};

const mostNeeded = async (locale?: string) => {
	const response = await askMostNeeded(locale);
	expect(response.status).toBe(200);
	const { suggestions } = (await response.json()) as {
		suggestions: MostNeededIntention[];
	};
	return suggestions;
};

const textsOf = (intentions: MostNeededIntention[]) => {
	return intentions.map((intention) => intention.text);
};

test("Unattended Intentions come first, oldest first, then those with the fewest Commitments, up to 5", async () => {
	await published("three Commitments", { daysOld: 40, commitments: 3 });
	await published("one Commitment", { daysOld: 30, commitments: 1 });
	await published("Unattended for 10 days", { daysOld: 10 });
	await published("two Commitments", { commitments: 2 });
	await published("new, no Commitments", { daysOld: 2 });
	await published("Unattended for 20 days", { daysOld: 20 });

	expect(textsOf(await mostNeeded())).toEqual([
		"Unattended for 20 days",
		"Unattended for 10 days",
		"new, no Commitments",
		"one Commitment",
		"two Commitments",
	]);
});

test("Intentions published more than 180 days ago are left out", async () => {
	await published("Unattended for 181 days", { daysOld: 181 });
	await published("Unattended for 179 days", { daysOld: 179 });

	expect(textsOf(await mostNeeded())).toEqual(["Unattended for 179 days"]);
});

test("only Unattended Intentions are marked, and no Commitment count is given", async () => {
	const unattended = await published("Unattended", { daysOld: 8 });
	const recent = await published("recent", { daysOld: 6 });
	const attended = await published("attended", { daysOld: 8, commitments: 1 });

	const response = await askMostNeeded();

	expect(await response.json()).toEqual({
		status: "suggested",
		suggestions: [
			{ intentionId: unattended, text: "Unattended", unattended: true },
			{ intentionId: recent, text: "recent", unattended: false },
			{ intentionId: attended, text: "attended", unattended: false },
		],
	});
});

test.each([
	["en", "For my brother's new job"],
	["pt-BR", "Pela prova da minha irmã"],
])(
	"in %s, only Intentions in that Language are returned",
	async (locale, text) => {
		await published("For my brother's new job", { language: "en" });
		await published("Pela prova da minha irmã", { language: "pt" });

		expect(textsOf(await mostNeeded(locale))).toEqual([text]);
	},
);

test("a Translation in the Visitor's Language qualifies, with its original", async () => {
	const intentionId = await translated(
		"Pela saúde da minha mãe",
		"For the health of my mother",
		{ daysOld: 8 },
	);

	expect(await mostNeeded()).toEqual([
		{
			intentionId,
			text: "For the health of my mother",
			original: "Pela saúde da minha mãe",
			translatedFrom: "pt",
			unattended: true,
		},
	]);
});

test("an Unattended Translation ranks above an original that has a Commitment", async () => {
	await published("attended original", { daysOld: 30, commitments: 1 });
	await translated("Tradução sem compromisso", "Unattended Translation", {
		daysOld: 8,
	});

	expect(textsOf(await mostNeeded())).toEqual([
		"Unattended Translation",
		"attended original",
	]);
});

test("an older Unattended Translation ranks above a newer Unattended original", async () => {
	await published("newer Unattended original", { daysOld: 10 });
	await translated("Tradução mais antiga", "older Unattended Translation", {
		daysOld: 20,
	});

	expect(textsOf(await mostNeeded())).toEqual([
		"older Unattended Translation",
		"newer Unattended original",
	]);
});

test("Intentions this Visitor committed to are left out, and ones only shown before are not", async () => {
	const committed = await published("committed by this Visitor");
	await published("only shown before");
	await published("committed by someone else", { commitments: 1 });
	await mostNeeded();
	await post("/api/commitments", { intentionIds: [committed] });

	expect(textsOf(await mostNeeded())).toEqual([
		"only shown before",
		"committed by someone else",
	]);
});

test("the returned Intentions can be committed to, and one that was not returned is refused", async () => {
	const returned = await published("Unattended", { daysOld: 10 });
	const notReturned = await published("Pela prova da minha irmã", {
		language: "pt",
	});
	await mostNeeded();

	expect(
		(await post("/api/commitments", { intentionIds: [notReturned] })).status,
	).toBe(422);
	expect(
		(await post("/api/commitments", { intentionIds: [returned] })).status,
	).toBe(201);
});

test.each([{}, { locale: "fr" }])(
	"a request without a supported Locale is a bad request: %j",
	async (body) => {
		expect((await post("/api/most-needed", body)).status).toBe(400);
	},
);

test("a first-time Visitor gets a Visitor cookie", async () => {
	const response = await createTestApp().request("/api/most-needed", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ locale: "en" }),
	});

	expect(response.headers.get("set-cookie")).toContain("intercede_visitor=");
});

test("with fewer than 5 available, all of them are returned", async () => {
	await published("Unattended", { daysOld: 10 });
	await published("one Commitment", { commitments: 1 });

	expect(textsOf(await mostNeeded())).toEqual(["Unattended", "one Commitment"]);
});

test("a Visitor who committed to everything in their Language gets an empty list", async () => {
	const committed = await published("the only one in English");
	await published("Pela prova da minha irmã", { language: "pt" });
	await mostNeeded();
	await post("/api/commitments", { intentionIds: [committed] });

	const response = await askMostNeeded();

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		status: "suggested",
		suggestions: [],
	});
});

test("a Visitor past the hourly limit is answered with 429, and nothing is recorded", async () => {
	await published("Unattended", { daysOld: 10 });
	for (let asked = 0; asked < 20; asked++) {
		expect(await mostNeeded()).toHaveLength(1);
	}

	const response = await askMostNeeded();

	expect(response.status).toBe(429);
	expect(await response.json()).toEqual({ status: "limit_reached" });
	expect(await testDatabase().select().from(suggestions)).toHaveLength(20);
});

test("the Most Needed limit is counted per Visitor", async () => {
	for (let asked = 0; asked <= 20; asked++) await askMostNeeded();

	expect((await askMostNeeded("en")).status).toBe(429);
	expect((await askMostNeeded("en", anotherVisitor)).status).toBe(200);
});
