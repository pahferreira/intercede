import type { Database } from "../../platform/database";
import {
	recountPrayerCounts,
	removeAgedCommitments,
} from "../adapters/persistence/commitment-store";
import { removeAgedSuggestions } from "../adapters/persistence/suggestion-store";

export const createRemoveAgedVisitorHistory = (database: Database) => {
	return () => {
		return database.transaction(async (tx) => {
			await recountPrayerCounts(tx);
			const commitments = await removeAgedCommitments(tx);
			const suggestions = await removeAgedSuggestions(tx);
			return { suggestions, commitments };
		});
	};
};
