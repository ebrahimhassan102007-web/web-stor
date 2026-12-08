-- S-27 field-level encryption for personal data.
--
-- Additive by design: no row is deleted, rewritten or re-encrypted here. The
-- columns are added empty, so every existing row keeps its legacy plaintext
-- and keeps working through the legacy fallback in the application.
-- Converting existing rows is a separate, explicit job
-- (scripts/encrypt-existing-data.ts) that is run on disposable databases first.
--
-- The CHECK constraints guarantee that a row which carries a sealed value
-- cannot also carry plaintext personal data in the legacy columns.
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_ciphertext" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_blind_index" varchar(64);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "display_name_ciphertext" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_blind_index_idx" ON "users" USING btree ("email_blind_index");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_source_present" CHECK ("users"."email" IS NOT NULL OR "users"."email_ciphertext" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_sealed_exclusive" CHECK ("users"."email_ciphertext" IS NULL OR "users"."email" IS NULL);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_blind_index_pair" CHECK (("users"."email_ciphertext" IS NULL) = ("users"."email_blind_index" IS NULL));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_display_name_sealed" CHECK ("users"."display_name_ciphertext" IS NULL OR "users"."display_name" = '');--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_ciphertext" text;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_sealed" CHECK ("orders"."shipping_ciphertext" IS NULL OR ("orders"."customer_name" = '' AND "orders"."email" = '' AND "orders"."address_line1" = '' AND "orders"."address_line2" = '' AND "orders"."city" = '' AND "orders"."postal_code" = '' AND "orders"."country" = ''));--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD COLUMN "contact_ciphertext" text;--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD CONSTRAINT "seller_profiles_contact_sealed" CHECK ("seller_profiles"."contact_ciphertext" IS NULL OR ("seller_profiles"."phone" = '' AND "seller_profiles"."business_registration" = ''));--> statement-breakpoint
ALTER TABLE "order_disputes" ADD COLUMN "details_ciphertext" text;--> statement-breakpoint
ALTER TABLE "order_disputes" ADD CONSTRAINT "order_disputes_details_sealed" CHECK ("order_disputes"."details_ciphertext" IS NULL OR "order_disputes"."details" = '');
