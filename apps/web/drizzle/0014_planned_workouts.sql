CREATE TYPE "public"."planned_workout_kind" AS ENUM('gym', 'activity', 'other');--> statement-breakpoint
CREATE TYPE "public"."workout_plan_link" AS ENUM('marked', 'matched', 'started');--> statement-breakpoint
CREATE TABLE "planned_workout" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"kind" "planned_workout_kind" NOT NULL,
	"name" text NOT NULL,
	"minutes" integer NOT NULL,
	"activity" text,
	"kcal" double precision,
	"position" integer NOT NULL,
	"skipped" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_number" (
	"user_id" text NOT NULL,
	"week_start" date NOT NULL,
	"per_week" integer,
	CONSTRAINT "weekly_number_user_id_week_start_pk" PRIMARY KEY("user_id","week_start")
);
--> statement-breakpoint
ALTER TABLE "manual_workout" ADD COLUMN "planned_workout_id" uuid;--> statement-breakpoint
ALTER TABLE "manual_workout" ADD COLUMN "plan_link" "workout_plan_link";--> statement-breakpoint
ALTER TABLE "planned_workout" ADD CONSTRAINT "planned_workout_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_number" ADD CONSTRAINT "weekly_number_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_workout_user_day_idx" ON "planned_workout" USING btree ("user_id","day");--> statement-breakpoint
ALTER TABLE "manual_workout" ADD CONSTRAINT "manual_workout_planned_workout_id_planned_workout_id_fk" FOREIGN KEY ("planned_workout_id") REFERENCES "public"."planned_workout"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_workout" ADD CONSTRAINT "manual_workout_planned_workout_id_unique" UNIQUE("planned_workout_id");