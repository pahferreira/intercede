import { createArchiveAgedOut, createDrainOutbox } from "./intentions";
import {
	createKeepCatalogInStep,
	createRemoveAgedVisitorHistory,
	type Embed,
	type Translate,
} from "./intercession";
import type { OpenAnalytics } from "./platform/analytics-port";
import type { Database } from "./platform/database";
import { removeExpiredRateLimitWindows } from "./platform/rate-limit";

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
	const removeAgedVisitorHistory = createRemoveAgedVisitorHistory(database);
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
			const removed = await removeAgedVisitorHistory();
			const windows = await removeExpiredRateLimitWindows(database);
			console.info(
				`sweeper tick: ${archived} ${archived === 1 ? "Intention" : "Intentions"} archived, ${dispatched} events dispatched, ${pending} left for the next tick, ${removed.suggestions} Suggestions, ${removed.commitments} Commitments and ${windows} rate limit windows removed`,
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
