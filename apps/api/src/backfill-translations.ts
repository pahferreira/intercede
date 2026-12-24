import {
	createBackfillTranslations,
	createNovaTranslator,
	createTitanEmbedder,
} from "./intercession";
import { createPostHogAnalytics, postHogSettings } from "./platform/analytics";
import {
	createDatabase,
	localOrConfiguredDatabaseUrl,
} from "./platform/database";

const backfillTranslations = createBackfillTranslations({
	database: createDatabase(localOrConfiguredDatabaseUrl()),
	embed: createTitanEmbedder(),
	translate: createNovaTranslator(),
});

const analytics = createPostHogAnalytics(postHogSettings())();
const { translated, failed } = await backfillTranslations(analytics);
await analytics.shutdown();
console.info(
	`backfill: ${translated} Translations stored, ${failed} failed; run it again to retry the failures`,
);
process.exit(failed === 0 ? 0 : 1);
