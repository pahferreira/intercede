ALTER TABLE "intercession"."catalog" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
UPDATE "intercession"."catalog" SET "published_at" = "intentions"."intentions"."published_at" FROM "intentions"."intentions" WHERE "intentions"."intentions"."id" = "intercession"."catalog"."intention_id";--> statement-breakpoint
ALTER TABLE "intercession"."catalog" ALTER COLUMN "published_at" SET NOT NULL;
