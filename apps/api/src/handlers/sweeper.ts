import { createNovaTranslator, createTitanEmbedder } from "../intercession";
import {
	createPostHogAnalytics,
	requirePostHogSettings,
} from "../platform/analytics";
import { createDatabase, requireDatabaseUrl } from "../platform/database";
import { createSweeperHandler } from "../sweep";

export const handler = createSweeperHandler({
	database: createDatabase(requireDatabaseUrl()),
	embed: createTitanEmbedder(),
	translate: createNovaTranslator(),
	openAnalytics: createPostHogAnalytics(requirePostHogSettings()),
});
