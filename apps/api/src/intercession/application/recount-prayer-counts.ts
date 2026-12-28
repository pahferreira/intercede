import type { Database } from "../../platform/database";
import { recountPrayerCounts } from "../adapters/persistence/commitment-store";

export const createRecountPrayerCounts = (database: Database) => {
	return async () => {
		await recountPrayerCounts(database);
	};
};
