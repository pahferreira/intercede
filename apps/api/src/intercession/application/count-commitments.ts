import type { Database } from "../../platform/database";
import { readPrayerCount } from "../adapters/persistence/commitment-store";

type CountCommitmentsDeps = { database: Database };

export const createCountCommitments = ({ database }: CountCommitmentsDeps) => {
	return (intentionId: string) => {
		return readPrayerCount(database, intentionId);
	};
};
