import type { Database } from "../../platform/database";
import { countUnattendedAmongPublishedMoreThan7DaysAgo } from "../adapters/persistence/catalog-store";

type MeasureUnattendedShareDeps = { database: Database };

export const createMeasureUnattendedShare = ({
	database,
}: MeasureUnattendedShareDeps) => {
	return async (now: Date) => {
		const { publishedMoreThan7DaysAgo, unattended } =
			await countUnattendedAmongPublishedMoreThan7DaysAgo(database, now);
		return {
			publishedMoreThan7DaysAgo,
			unattended,
			share:
				publishedMoreThan7DaysAgo === 0
					? 0
					: unattended / publishedMoreThan7DaysAgo,
		};
	};
};
