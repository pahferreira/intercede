import type { Database } from "../../platform/database";
import { countPublishedOverAWeekAgo } from "../adapters/persistence/catalog-store";

type MeasureUnattendedShareDeps = { database: Database };

export const createMeasureUnattendedShare = ({
	database,
}: MeasureUnattendedShareDeps) => {
	return async (now: Date) => {
		const { publishedOverAWeekAgo, unattended } =
			await countPublishedOverAWeekAgo(database, now);
		return {
			publishedOverAWeekAgo,
			unattended,
			share:
				publishedOverAWeekAgo === 0 ? 0 : unattended / publishedOverAWeekAgo,
		};
	};
};
