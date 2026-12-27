CREATE TYPE "public"."exercise_kind" AS ENUM('weighted', 'bodyweight');--> statement-breakpoint
CREATE TABLE "earlier_best" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"exercise_id" uuid NOT NULL,
	"weight_kg" double precision,
	"reps" integer NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exercise" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"norm_name" text NOT NULL,
	"kind" "exercise_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exercise_user_name_unique" UNIQUE("user_id","norm_name")
);
--> statement-breakpoint
CREATE TABLE "gym_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"workout_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gym_session_workout_id_unique" UNIQUE("workout_id")
);
--> statement-breakpoint
CREATE TABLE "gym_set" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"exercise_position" integer NOT NULL,
	"position" integer NOT NULL,
	"weight_kg" double precision,
	"reps" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "earlier_best" ADD CONSTRAINT "earlier_best_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earlier_best" ADD CONSTRAINT "earlier_best_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session" ADD CONSTRAINT "gym_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session" ADD CONSTRAINT "gym_session_workout_id_manual_workout_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."manual_workout"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_set" ADD CONSTRAINT "gym_set_session_id_gym_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."gym_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_set" ADD CONSTRAINT "gym_set_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "earlier_best_exercise_idx" ON "earlier_best" USING btree ("exercise_id");--> statement-breakpoint
CREATE INDEX "gym_set_session_idx" ON "gym_set" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "gym_set_exercise_idx" ON "gym_set" USING btree ("exercise_id");