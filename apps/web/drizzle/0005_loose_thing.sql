CREATE TYPE "public"."dish_basis" AS ENUM('menu', 'estimate', 'owner');--> statement-breakpoint
CREATE TYPE "public"."dish_type" AS ENUM('main', 'light', 'side', 'dessert', 'drink');--> statement-breakpoint
CREATE TABLE "restaurant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"norm_name" text NOT NULL,
	"typed_name" text,
	"menu_read_at" timestamp with time zone,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_user_name_unique" UNIQUE("user_id","norm_name")
);
--> statement-breakpoint
CREATE TABLE "restaurant_dish" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"norm_name" text NOT NULL,
	"comes_with" text,
	"type" "dish_type" NOT NULL,
	"kcal" double precision NOT NULL,
	"protein_g" double precision NOT NULL,
	"carbs_g" double precision NOT NULL,
	"fat_g" double precision NOT NULL,
	"basis" "dish_basis" NOT NULL,
	"rejected_kcal" double precision,
	"source_url" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"added_by_owner" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_dish_name_unique" UNIQUE("restaurant_id","norm_name")
);
--> statement-breakpoint
ALTER TABLE "restaurant" ADD CONSTRAINT "restaurant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_dish" ADD CONSTRAINT "restaurant_dish_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;