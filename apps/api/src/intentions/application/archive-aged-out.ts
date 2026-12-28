import type { Database } from "../../platform/database";
import { archiveAgedOutIntentions } from "../adapters/persistence/intention-store";

type ArchiveAgedOut = () => Promise<number>;

export const createArchiveAgedOut =
	(database: Database): ArchiveAgedOut =>
	() => {
		return archiveAgedOutIntentions(database);
	};
