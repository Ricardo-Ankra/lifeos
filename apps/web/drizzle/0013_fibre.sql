ALTER TABLE "food_log" ADD COLUMN "fibre_g" double precision;--> statement-breakpoint
ALTER TABLE "food_log" ADD COLUMN "fibre_unknown_kcal" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "food_log_line" ADD COLUMN "fibre_per_100g" double precision;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "fibre_g" double precision;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "fibre_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "fibre_g" double precision;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "fibre_g" integer;--> statement-breakpoint
ALTER TABLE "restaurant_dish" ADD COLUMN "fibre_g" double precision;