import { expect, test } from "bun:test";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderAt } from "../test/render";

test("language toggle marks the current language as pressed", async () => {
	await renderAt("/request-intention", "pt-BR");
	await screen.findByRole("heading", { name: "Envie seu pedido de oração" });

	const group = screen.getByRole("group", { name: "Idioma" });
	expect(group).toBeDefined();
	expect(
		screen.getByRole("button", { name: "Português", pressed: true }),
	).toBeDefined();
	expect(
		screen.getByRole("button", { name: "English", pressed: false }),
	).toBeDefined();
});

test("language toggle switches the page language and remembers it", async () => {
	await renderAt("/request-intention", "en");
	await screen.findByRole("heading", { name: "Submit your prayer request" });
	expect(
		screen.getByRole("button", { name: "English", pressed: true }),
	).toBeDefined();

	fireEvent.click(screen.getByRole("button", { name: "Português" }));

	expect(
		await screen.findByRole("heading", {
			name: "Envie seu pedido de oração",
		}),
	).toBeDefined();
	expect(localStorage.getItem("intercede.locale")).toBe("pt-BR");

	fireEvent.click(screen.getByRole("button", { name: "English" }));

	expect(
		await screen.findByRole("heading", {
			name: "Submit your prayer request",
		}),
	).toBeDefined();
	expect(localStorage.getItem("intercede.locale")).toBe("en");
});

test("header shows the Intercede mark as a link home", async () => {
	await renderAt("/pray", "en");

	const header = await screen.findByRole("banner");
	expect(
		within(header)
			.getByRole("link", { name: "Intercede" })
			.getAttribute("href"),
	).toBe("/");
});
