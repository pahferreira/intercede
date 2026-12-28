CREATE TABLE "intercession"."commitment_counts" (
	"intention_id" uuid PRIMARY KEY NOT NULL,
	"intercessors" integer NOT NULL
);
--> statement-breakpoint
INSERT INTO "intercession"."commitment_counts" ("intention_id", "intercessors")
SELECT "intention_id", count(DISTINCT "visitor_id")
FROM "intercession"."commitments"
GROUP BY "intention_id";
