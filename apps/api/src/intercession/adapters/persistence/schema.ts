import { sql } from "drizzle-orm";
import {
	boolean,
	date,
	index,
	integer,
	pgSchema,
	primaryKey,
	text,
	timestamp,
	uuid,
	vector,
} from "drizzle-orm/pg-core";
import type { Language } from "../../../intentions";
import { embeddingDimensions } from "../../application/embed";

export const intercessionSchema = pgSchema("intercession");

export const catalog = intercessionSchema.table(
	"catalog",
	{
		intentionId: uuid("intention_id").notNull(),
		text: text().notNull(),
		language: text().$type<Language>().notNull(),
		original: boolean().notNull().default(true),
		embedding: vector({ dimensions: embeddingDimensions }).notNull(),
		publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.intentionId, table.language] })],
);

export const suggestions = intercessionSchema.table(
	"suggestions",
	{
		visitorId: uuid("visitor_id").notNull(),
		intentionId: uuid("intention_id").notNull(),
		suggestedAt: timestamp("suggested_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [
		index("suggestions_visitor_intention_suggested_at_idx").on(
			table.visitorId,
			table.intentionId,
			table.suggestedAt,
		),
		index("suggestions_suggested_at_idx").on(table.suggestedAt),
	],
);

export const commitments = intercessionSchema.table(
	"commitments",
	{
		visitorId: uuid("visitor_id").notNull(),
		intentionId: uuid("intention_id").notNull(),
		committedOn: date("committed_on")
			.notNull()
			.default(sql`(now() at time zone 'utc')::date`),
		committedAt: timestamp("committed_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [
		primaryKey({
			columns: [table.visitorId, table.intentionId, table.committedOn],
		}),
		index("commitments_committed_at_idx").on(table.committedAt),
		index("commitments_intention_visitor_idx").on(
			table.intentionId,
			table.visitorId,
		),
	],
);

export const commitmentCounts = intercessionSchema.table("commitment_counts", {
	intentionId: uuid("intention_id").primaryKey(),
	intercessors: integer().notNull(),
});
