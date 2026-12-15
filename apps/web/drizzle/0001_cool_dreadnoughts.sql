CREATE TYPE "public"."ingredient_kind" AS ENUM('generic', 'packaged');--> statement-breakpoint
CREATE TYPE "public"."ingredient_state" AS ENUM('raw', 'cooked', 'na');--> statement-breakpoint
CREATE TYPE "public"."nutrition_source" AS ENUM('usda', 'estimate', 'label');--> statement-breakpoint
ALTER TYPE "public"."food_source" ADD VALUE 'recipe';--> statement-breakpoint
CREATE TABLE "ingredient" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"norm_name" text NOT NULL,
	"state" "ingredient_state" NOT NULL,
	"kind" "ingredient_kind" NOT NULL,
	"kcal" double precision NOT NULL,
	"protein_g" double precision NOT NULL,
	"carbs_g" double precision NOT NULL,
	"fat_g" double precision NOT NULL,
	"source" "nutrition_source" NOT NULL,
	"usda_fdc_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_user_name_state_unique" UNIQUE("user_id","norm_name","state")
);
--> statement-breakpoint
CREATE TABLE "recipe" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"portions" integer NOT NULL,
	"ingredient_text" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"source_text" text NOT NULL,
	"name" text NOT NULL,
	"state" "ingredient_state" NOT NULL,
	"quantity" double precision,
	"unit" text,
	"grams" double precision,
	"ingredient_id" uuid
);
--> statement-breakpoint
ALTER TABLE "food_log" ADD COLUMN "recipe_id" uuid;--> statement-breakpoint
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_user_idx" ON "recipe" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "recipe_line_recipe_idx" ON "recipe_line" USING btree ("recipe_id");--> statement-breakpoint
ALTER TABLE "food_log" ADD CONSTRAINT "food_log_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE set null ON UPDATE no action;