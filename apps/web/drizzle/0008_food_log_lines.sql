CREATE TABLE "food_log_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_log_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"grams" double precision NOT NULL,
	"kcal_per_100g" double precision NOT NULL,
	"protein_per_100g" double precision NOT NULL,
	"carbs_per_100g" double precision NOT NULL,
	"fat_per_100g" double precision NOT NULL,
	"source" "nutrition_source" NOT NULL,
	"amount_guessed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "food_log_line" ADD CONSTRAINT "food_log_line_food_log_id_food_log_id_fk" FOREIGN KEY ("food_log_id") REFERENCES "public"."food_log"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_log_line_entry_idx" ON "food_log_line" USING btree ("food_log_id");