ALTER TABLE "intentions"."outbox" ADD COLUMN "claimed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "intentions"."outbox" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;