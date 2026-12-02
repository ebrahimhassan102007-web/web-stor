-- 0012: wallet transfer orders — one active request per user, immutable
-- business fields, server-owned fees, audited state machine.
--
-- Additive only: three new tables, one guard function + trigger pair, and a
-- seeded route matrix. Nothing existing is altered, dropped or rewritten, and
-- no row of any existing table is touched.
--
-- Money here is integer EGP minor units (piastres). E-Vora's USD wallet
-- ledger (`wallet_accounts` / `wallet_ledger`) is deliberately untouched: a
-- transfer request never moves stored funds by itself — it records a request
-- that an authorized, server-side process reviews.
--
-- The partial unique index is the race-proof "one active transfer per user"
-- rule: two concurrent INSERTs for the same user cannot both commit, so a
-- check-then-insert in application code is never the only defence.

CREATE TABLE "wallet_transfer_routes" (
	"id" serial PRIMARY KEY,
	"source" varchar(32) NOT NULL,
	"destination" varchar(32) NOT NULL,
	"fee_percent_bps" integer NOT NULL DEFAULT 0,
	"fee_fixed_minor" integer NOT NULL DEFAULT 0,
	"min_amount_minor" integer NOT NULL,
	"max_amount_minor" integer NOT NULL,
	"active" boolean NOT NULL DEFAULT true,
	"updated_at" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "wallet_transfer_routes_pair_unique" UNIQUE ("source","destination"),
	CONSTRAINT "wallet_transfer_routes_known_source" CHECK ("source" IN ('vodafone_cash','orange_cash','etisalat_cash','we_pay')),
	CONSTRAINT "wallet_transfer_routes_known_destination" CHECK ("destination" IN ('vodafone_cash','orange_cash','etisalat_cash','we_pay','instapay')),
	CONSTRAINT "wallet_transfer_routes_fee_nonnegative" CHECK ("fee_percent_bps" >= 0 AND "fee_percent_bps" <= 10000 AND "fee_fixed_minor" >= 0),
	CONSTRAINT "wallet_transfer_routes_range_valid" CHECK ("min_amount_minor" > 0 AND "max_amount_minor" >= "min_amount_minor")
);
--> statement-breakpoint
CREATE TABLE "wallet_transfer_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"order_number" varchar(32) NOT NULL,
	"source" varchar(32) NOT NULL,
	"destination" varchar(32) NOT NULL,
	"amount_minor" integer NOT NULL,
	"fee_minor" integer NOT NULL,
	"total_minor" integer NOT NULL,
	"currency" char(3) NOT NULL DEFAULT 'EGP',
	"fee_snapshot" jsonb NOT NULL,
	"status" varchar(24) NOT NULL DEFAULT 'pending',
	"payment_reference" varchar(128),
	"payment_reference_submitted_at" timestamp with time zone,
	"idempotency_key" varchar(64) NOT NULL,
	"created_at" timestamp with time zone NOT NULL DEFAULT now(),
	"updated_at" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "wallet_transfer_orders_number_unique" UNIQUE ("order_number"),
	CONSTRAINT "wallet_transfer_orders_idempotency_unique" UNIQUE ("idempotency_key"),
	CONSTRAINT "wallet_transfer_orders_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "wallet_transfer_orders_status_known" CHECK ("status" IN ('pending','awaiting_verification','under_review','processing','completed','rejected','cancelled')),
	CONSTRAINT "wallet_transfer_orders_currency_egp" CHECK ("currency" = 'EGP'),
	CONSTRAINT "wallet_transfer_orders_amount_positive" CHECK ("amount_minor" > 0),
	CONSTRAINT "wallet_transfer_orders_fee_nonnegative" CHECK ("fee_minor" >= 0),
	CONSTRAINT "wallet_transfer_orders_total_sums" CHECK ("total_minor" = "amount_minor" + "fee_minor"),
	CONSTRAINT "wallet_transfer_orders_reference_shape" CHECK ("payment_reference" IS NULL OR (length(btrim("payment_reference")) >= 4 AND length("payment_reference") <= 128))
);
--> statement-breakpoint
CREATE TABLE "wallet_transfer_events" (
	"id" serial PRIMARY KEY,
	"order_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"actor_role" varchar(16) NOT NULL,
	"action" varchar(48) NOT NULL,
	"from_status" varchar(24),
	"to_status" varchar(24),
	"detail" varchar(256) NOT NULL DEFAULT '',
	"created_at" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "wallet_transfer_events_order_fk" FOREIGN KEY ("order_id") REFERENCES "public"."wallet_transfer_orders"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "wallet_transfer_events_actor_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "wallet_transfer_events_role_known" CHECK ("actor_role" IN ('user','admin','system'))
);
--> statement-breakpoint
CREATE INDEX "wallet_transfer_orders_user_created_idx" ON "wallet_transfer_orders" ("user_id","created_at");
--> statement-breakpoint
CREATE INDEX "wallet_transfer_orders_status_idx" ON "wallet_transfer_orders" ("status");
--> statement-breakpoint
-- The one-active-order rule, enforced by storage: a second row for the same
-- user cannot commit while any row of theirs is in an active status.
CREATE UNIQUE INDEX "wallet_transfer_orders_active_user_idx" ON "wallet_transfer_orders" ("user_id") WHERE "status" IN ('pending','awaiting_verification','under_review','processing');
--> statement-breakpoint
-- Keep the 0011 posture for the new tables: RLS on, no API-role grants
-- (default privileges were reset in 0011, and the app connects as owner /
-- service_role which bypass RLS by design).
ALTER TABLE "wallet_transfer_routes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wallet_transfer_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wallet_transfer_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Server-side immutability + state machine, enforced even if a future code
-- path (or a direct SQL session) tries to bypass the application layer:
--   * business fields (owner, route, money, fee snapshot, keys) never change;
--   * a payment reference may be set or corrected only while the order is
--     still awaiting verification, and never cleared;
--   * status only follows the allowed forward edges; terminal states freeze;
--   * `updated_at` is stamped by the database, never by the client.
CREATE FUNCTION wallet_transfer_orders_guard() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.destination IS DISTINCT FROM OLD.destination
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.fee_minor IS DISTINCT FROM OLD.fee_minor
     OR NEW.total_minor IS DISTINCT FROM OLD.total_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.fee_snapshot IS DISTINCT FROM OLD.fee_snapshot
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'wallet transfer order business fields are immutable';
  END IF;
  IF NEW.payment_reference IS DISTINCT FROM OLD.payment_reference THEN
    IF OLD.payment_reference IS NOT NULL THEN
      RAISE EXCEPTION 'wallet transfer payment reference is write-once';
    END IF;
    IF OLD.status NOT IN ('pending','awaiting_verification') THEN
      RAISE EXCEPTION 'wallet transfer payment reference is locked after review starts';
    END IF;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'pending' AND NEW.status IN ('awaiting_verification','under_review','processing','rejected','cancelled'))
      OR (OLD.status = 'awaiting_verification' AND NEW.status IN ('under_review','processing','rejected','cancelled'))
      OR (OLD.status = 'under_review' AND NEW.status IN ('processing','rejected','cancelled'))
      OR (OLD.status = 'processing' AND NEW.status IN ('completed','rejected'))
    ) THEN
      RAISE EXCEPTION 'invalid wallet transfer status transition: % -> %', OLD.status, NEW.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER wallet_transfer_orders_guard_trigger
  BEFORE UPDATE ON wallet_transfer_orders
  FOR EACH ROW EXECUTE FUNCTION wallet_transfer_orders_guard();
--> statement-breakpoint
-- Seeded corridors E-Vora actually accepts for manual, server-side review.
-- Fees are E-Vora's service fee (percent in basis points + fixed minor unit);
-- provider-side fees, when a live integration adds them, must be recorded as a
-- separate server-computed line, never taken from the client. Admins adjust
-- these rows through `npm run ops -- transfers route …`.
INSERT INTO "wallet_transfer_routes" ("source", "destination", "fee_percent_bps", "fee_fixed_minor", "min_amount_minor", "max_amount_minor") VALUES
  ('vodafone_cash', 'orange_cash', 100, 0, 5000, 5000000),
  ('vodafone_cash', 'etisalat_cash', 100, 0, 5000, 5000000),
  ('vodafone_cash', 'we_pay', 100, 0, 5000, 5000000),
  ('vodafone_cash', 'instapay', 100, 0, 5000, 5000000),
  ('orange_cash', 'vodafone_cash', 100, 0, 5000, 5000000),
  ('orange_cash', 'etisalat_cash', 100, 0, 5000, 5000000),
  ('orange_cash', 'we_pay', 100, 0, 5000, 5000000),
  ('orange_cash', 'instapay', 100, 0, 5000, 5000000),
  ('etisalat_cash', 'vodafone_cash', 100, 0, 5000, 5000000),
  ('etisalat_cash', 'orange_cash', 100, 0, 5000, 5000000),
  ('etisalat_cash', 'we_pay', 100, 0, 5000, 5000000),
  ('etisalat_cash', 'instapay', 100, 0, 5000, 5000000),
  ('we_pay', 'vodafone_cash', 100, 0, 5000, 5000000),
  ('we_pay', 'orange_cash', 100, 0, 5000, 5000000),
  ('we_pay', 'etisalat_cash', 100, 0, 5000, 5000000),
  ('we_pay', 'instapay', 100, 0, 5000, 5000000);
