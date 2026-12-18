import { createMeasureUnattendedShare } from "../apps/api/src/intercession";
import {
	createDatabase,
	localOrConfiguredDatabaseUrl,
} from "../apps/api/src/platform/database";

const measure = createMeasureUnattendedShare({
	database: createDatabase(localOrConfiguredDatabaseUrl()),
});
const { publishedMoreThan7DaysAgo, unattended, share } = await measure(
	new Date(),
);

console.info(
	`Unattended: ${unattended} of ${publishedMoreThan7DaysAgo} Intentions published more than 7 days ago (${(share * 100).toFixed(1)}%)`,
);
process.exit(0);
