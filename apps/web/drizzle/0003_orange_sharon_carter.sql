CREATE TYPE "public"."pack_unit" AS ENUM('g', 'ml', 'each');--> statement-breakpoint
CREATE TYPE "public"."price_run_kind" AS ENUM('daily', 'manual');--> statement-breakpoint
CREATE TYPE "public"."price_run_outcome" AS ENUM('running', 'ok', 'blocked', 'error');--> statement-breakpoint
CREATE TYPE "public"."price_source" AS ENUM('shop', 'typed');--> statement-breakpoint
CREATE TYPE "public"."shop" AS ENUM('woolworths');--> statement-breakpoint
ALTER TYPE "public"."nutrition_source" ADD VALUE 'product';--> statement-breakpoint
CREATE TABLE "ingredient_product" (
	"user_id" text NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"preferred" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_product_ingredient_id_product_id_pk" PRIMARY KEY("ingredient_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"price_cents" integer NOT NULL,
	"was_price_cents" integer,
	"on_special" boolean DEFAULT false NOT NULL,
	"source" "price_source" NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop" "shop" NOT NULL,
	"kind" "price_run_kind" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"priced" integer DEFAULT 0 NOT NULL,
	"not_found" integer DEFAULT 0 NOT NULL,
	"outcome" "price_run_outcome" DEFAULT 'running' NOT NULL,
	"message" text
);
--> statement-breakpoint
CREATE TABLE "product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop" "shop" NOT NULL,
	"shop_product_id" text NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"pack_amount" double precision,
	"pack_unit" "pack_unit",
	"sold_by_weight" boolean DEFAULT false NOT NULL,
	"price_cents" integer,
	"per_kg_cents" integer,
	"was_price_cents" integer,
	"on_special" boolean DEFAULT false NOT NULL,
	"price_source" "price_source",
	"checked_at" timestamp with time zone,
	"not_seen_since" timestamp with time zone,
	"category_path" text,
	"page_path" text NOT NULL,
	"image_url" text,
	"kcal" double precision,
	"protein_g" double precision,
	"carbs_g" double precision,
	"fat_g" double precision,
	"nutrition_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_shop_product_unique" UNIQUE("shop","shop_product_id")
);
--> statement-breakpoint
CREATE TABLE "shop_category" (
	"shop" "shop" NOT NULL,
	"path" text NOT NULL,
	"checked_at" timestamp with time zone,
	"results" jsonb,
	CONSTRAINT "shop_category_shop_path_pk" PRIMARY KEY("shop","path")
);
--> statement-breakpoint
CREATE TABLE "shop_mark" (
	"user_id" text NOT NULL,
	"week_start" date NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"ticked" boolean DEFAULT false NOT NULL,
	"already_have" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_mark_user_id_week_start_ingredient_id_pk" PRIMARY KEY("user_id","week_start","ingredient_id")
);
--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "nutrition_product_id" uuid;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "raw_ingredient_id" uuid;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "raw_grams_per_100_cooked" double precision;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "grams_per_item" double precision;--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "bought_as_is" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredient_product" ADD CONSTRAINT "ingredient_product_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_product" ADD CONSTRAINT "ingredient_product_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_product" ADD CONSTRAINT "ingredient_product_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_mark" ADD CONSTRAINT "shop_mark_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_mark" ADD CONSTRAINT "shop_mark_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_history_product_checked_idx" ON "price_history" USING btree ("product_id","checked_at");--> statement-breakpoint
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_nutrition_product_id_product_id_fk" FOREIGN KEY ("nutrition_product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_raw_ingredient_id_ingredient_id_fk" FOREIGN KEY ("raw_ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE set null ON UPDATE no action;