ALTER TABLE "intercession"."catalog" DROP CONSTRAINT "catalog_pkey";--> statement-breakpoint
ALTER TABLE "intercession"."catalog" ADD CONSTRAINT "catalog_intention_id_language_pk" PRIMARY KEY("intention_id","language");--> statement-breakpoint
ALTER TABLE "intercession"."catalog" ADD COLUMN "original" boolean DEFAULT true NOT NULL;
