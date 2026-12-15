CREATE TYPE "public"."meal_slot" AS ENUM('breakfast', 'lunch', 'dinner', 'snack');--> statement-breakpoint
CREATE TABLE "eater" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"portion_factor" double precision NOT NULL,
	"is_owner" boolean DEFAULT false NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"slot" "meal_slot" NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"skipped" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_item_eater" (
	"plan_item_id" uuid NOT NULL,
	"eater_id" uuid NOT NULL,
	CONSTRAINT "plan_item_eater_plan_item_id_eater_id_pk" PRIMARY KEY("plan_item_id","eater_id")
);
--> statement-breakpoint
ALTER TABLE "food_log" ADD COLUMN "plan_item_id" uuid;--> statement-breakpoint
ALTER TABLE "eater" ADD CONSTRAINT "eater_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item_eater" ADD CONSTRAINT "plan_item_eater_plan_item_id_plan_item_id_fk" FOREIGN KEY ("plan_item_id") REFERENCES "public"."plan_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_item_eater" ADD CONSTRAINT "plan_item_eater_eater_id_eater_id_fk" FOREIGN KEY ("eater_id") REFERENCES "public"."eater"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "eater_user_name_unique" ON "eater" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "eater_one_owner" ON "eater" USING btree ("user_id") WHERE "eater"."is_owner";--> statement-breakpoint
CREATE INDEX "plan_item_user_day_idx" ON "plan_item" USING btree ("user_id","day");--> statement-breakpoint
ALTER TABLE "food_log" ADD CONSTRAINT "food_log_plan_item_id_plan_item_id_fk" FOREIGN KEY ("plan_item_id") REFERENCES "public"."plan_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_log" ADD CONSTRAINT "food_log_plan_item_unique" UNIQUE("plan_item_id");