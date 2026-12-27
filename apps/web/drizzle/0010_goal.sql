CREATE TYPE "public"."goal_kind" AS ENUM('fat_loss', 'maintenance', 'muscle_gain');--> statement-breakpoint
CREATE TYPE "public"."goal_pace_kind" AS ENUM('percent', 'fixed');--> statement-breakpoint
CREATE TABLE "goal" (
	"user_id" text NOT NULL,
	"kind" "goal_kind" NOT NULL,
	"start_day" date NOT NULL,
	"origin_day" date,
	"origin_weight_kg" double precision,
	"target_weight_kg" double precision,
	"target_day" date,
	"pace_kind" "goal_pace_kind" NOT NULL,
	"pace_value" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_user_id_start_day_pk" PRIMARY KEY("user_id","start_day")
);
--> statement-breakpoint
ALTER TABLE "weigh_in" ADD COLUMN "body_fat_pct" double precision;--> statement-breakpoint
ALTER TABLE "weigh_in" ADD COLUMN "muscle_kg" double precision;--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "goal" ("user_id", "kind", "start_day", "pace_kind", "pace_value")
SELECT "user_id", 'fat_loss', '2000-01-01', 'fixed', "goal_kg_per_week" FROM "profile"
WHERE "sex" IS NOT NULL AND "birth_date" IS NOT NULL AND "height_cm" IS NOT NULL;
