ALTER TABLE "goal" ADD COLUMN "burn_adjust_kcal" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "goal" ADD COLUMN "suggestions_hidden_until" date;