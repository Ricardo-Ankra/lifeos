CREATE TYPE "public"."day_rating_kind" AS ENUM('as_logged', 'normal', 'big', 'blowout');--> statement-breakpoint
CREATE TABLE "day_rating" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"rating" "day_rating_kind" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_rating_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
ALTER TABLE "day_rating" ADD CONSTRAINT "day_rating_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;