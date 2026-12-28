import { createArchiveAgedOut, createDrainOutbox } from "./intentions";
import {
	createKeepCatalogInStep,
	createRecountPrayerCounts,
	type Embed,
	type Translate,
} from "./intercession";
import type { OpenAnalytics } from "./platform/analytics-port";
import type { Database } from "./platform/database";

type SweepDependencies = {
	database: Database;
	embed: Embed;
	translate: Translate;
	openAnalytics: OpenAnalytics;
};

export const createSweep = ({
	database,
	embed,
	translate,
	openAnalytics,
}: SweepDependencies) => {
	const archiveAgedOut = createArchiveAgedOut(database);
	const drainOutbox = createDrainOutbox(database);
	const recountPrayerCounts = createRecountPrayerCounts(database);
	const keepCatalogInStep = createKeepCatalogInStep({
		database,
		embed,
		translate,
	});
	return async () => {
		const analytics = openAnalytics();
		try {
			const archived = await archiveAgedOut();
			const { dispatched, pending } = await drainOutbox((event) =>
				keepCatalogInStep(event, analytics),
			);
			await recountPrayerCounts();
			console.info(
				`sweeper tick: ${archived} ${archived === 1 ? "Intention" : "Intentions"} archived, ${dispatched} events dispatched, ${pending} left for the next tick`,
			);
			return { pending };
		} catch (error) {
			analytics.captureException(error);
			throw error;
		} finally {
			await analytics.shutdown();
		}
	};
};

export const createSweeperHandler = (deps: SweepDependencies) => {
	const sweep = createSweep(deps);
	return async () => {
		const { pending } = await sweep();
		if (pending > 0) {
			throw new Error(
				`${pending} ${pending === 1 ? "event" : "events"} left pending`,
			);
		}
	};
};
