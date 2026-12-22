import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { languages } from "../../../intentions";
import type { AnalyticsEnv } from "../../../platform/analytics-port";
import { visitorCookie } from "../../../platform/visitor";
import type { SuggestMostNeeded } from "../../application/suggest-most-needed";

const mostNeededRequest = z.object({
	locale: z
		.string()
		.max(35)
		.transform((locale) => locale.toLowerCase().split("-")[0])
		.pipe(z.enum(languages)),
});

export const mostNeededRoutes = (suggestMostNeeded: SuggestMostNeeded) => {
	return new Hono<AnalyticsEnv>()
		.use("/most-needed", visitorCookie)
		.post("/most-needed", zValidator("json", mostNeededRequest), async (c) => {
			const suggested = await suggestMostNeeded({
				language: c.req.valid("json").locale,
				visitorId: c.var.visitorId,
			});
			if (!suggested.ok) {
				return c.json({ status: "limit_reached" } as const, 429);
			}
			return c.json(
				{ status: "suggested", suggestions: suggested.value } as const,
				200,
			);
		});
};
