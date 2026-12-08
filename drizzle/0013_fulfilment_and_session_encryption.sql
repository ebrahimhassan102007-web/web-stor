-- S-27 field-level encryption, part 2: customer delivery input, the order-item
-- fulfilment copies derived from it, and the account session user-agent.
--
-- Additive by design, like 0012: nothing is deleted, rewritten or re-encrypted
-- here. New columns start NULL, so every legacy row keeps its plaintext and is
-- read through the legacy fallback. Conversion is an explicit, batched job
-- (scripts/encrypt-existing-data.ts --seal) run on disposable databases first.
--
-- The CHECK constraints guarantee that a row which carries a sealed value does
-- not also carry the plaintext value in the same column pair. They do not force
-- sealing of new rows, because legacy rows legitimately hold plaintext; the
-- application writes sealed values for every new row.
ALTER TABLE "cart_items" ADD COLUMN "input_value_ciphertext" text;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_input_sealed_exclusive" CHECK ("cart_items"."input_value" IS NULL OR "cart_items"."input_value_ciphertext" IS NULL);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "delivery_info_ciphertext" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "fulfillment_target_ciphertext" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_fulfilment_sealed_exclusive" CHECK (("order_items"."delivery_info" IS NULL OR "order_items"."delivery_info_ciphertext" IS NULL) AND ("order_items"."fulfillment_target" IS NULL OR "order_items"."fulfillment_target_ciphertext" IS NULL));--> statement-breakpoint
ALTER TABLE "account_sessions" ADD COLUMN "user_agent_ciphertext" text;--> statement-breakpoint
ALTER TABLE "account_sessions" ADD CONSTRAINT "account_sessions_user_agent_sealed_exclusive" CHECK ("account_sessions"."user_agent" = '' OR "account_sessions"."user_agent_ciphertext" IS NULL);
