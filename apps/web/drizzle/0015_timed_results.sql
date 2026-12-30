CREATE TYPE "public"."hyrox_division" AS ENUM('women-open', 'women-pro', 'men-open', 'men-pro');--> statement-breakpoint
CREATE TYPE "public"."timed_event" AS ENUM('run', 'sim', 'skierg', 'sled-push', 'sled-pull', 'burpee-broad-jumps', 'row', 'farmers-carry', 'sandbag-lunges', 'wall-balls');--> statement-breakpoint
CREATE TYPE "public"."timed_kind" AS ENUM('run', 'hyrox', 'sim');--> statement-breakpoint
CREATE TABLE "timed_result" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"workout_id" uuid,
	"day" date,
	"position" integer NOT NULL,
	"event" timed_event NOT NULL,
	"metres" integer,
	"reps" integer,
	"weight_kg" double precision,
	"division" "hyrox_division",
	"seconds" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timed_result_workout_or_day" CHECK (("timed_result"."workout_id" is null) <> ("timed_result"."day" is null))
);
--> statement-breakpoint
CREATE TABLE "timed_session" (
	"workout_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" timed_kind NOT NULL
);
--> statement-breakpoint
ALTER TABLE "timed_result" ADD CONSTRAINT "timed_result_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timed_result" ADD CONSTRAINT "timed_result_workout_id_timed_session_workout_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."timed_session"("workout_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timed_session" ADD CONSTRAINT "timed_session_workout_id_manual_workout_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."manual_workout"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timed_session" ADD CONSTRAINT "timed_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "timed_result_user_idx" ON "timed_result" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "timed_result_workout_idx" ON "timed_result" USING btree ("workout_id");