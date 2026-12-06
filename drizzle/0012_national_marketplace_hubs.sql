-- 0012: National specialist marketplaces (Egypt) — classifieds listings.
--
-- Hand-reviewed against 0000…0011: touches ONLY new objects. Never alters
-- `products`, orders, carts, wallet_ledger, fulfillment_vault, payout or escrow
-- tables. Every statement is idempotent, and this migration is intentionally
-- absent from `REQUIREMENTS` in `src/lib/db/migrations.ts` so it is always
-- executed (never silently "adopted" without its RLS/revoke statements).
--
-- Tables created:
--   seller_marketplaces         — hubs each seller/broker opted into
--   marketplace_listings        — classifieds with revision-gated moderation
--   marketplace_listing_images  — sharp-reencoded WebP bytes (EXIF stripped)
--   marketplace_listing_events  — append-only lifecycle/moderation audit trail
--   marketplace_inquiries       — buyer → advertiser leads (seller-only reads)

CREATE TABLE IF NOT EXISTS "public"."marketplace_listings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "seller_id" uuid NOT NULL,
  "marketplace_slug" varchar(32) NOT NULL,
  "category" varchar(48) NOT NULL,
  "title" varchar(160) NOT NULL,
  "description" text NOT NULL,
  "price_type" varchar(16) DEFAULT 'fixed' NOT NULL,
  "price_egp" bigint DEFAULT 0 NOT NULL,
  "price_period" varchar(24) DEFAULT 'total' NOT NULL,
  "governorate" varchar(48) NOT NULL,
  "city" varchar(96) NOT NULL,
  "area" varchar(96) DEFAULT '' NOT NULL,
  "advertiser_role" varchar(16) DEFAULT 'seller' NOT NULL,
  "contact_method" varchar(16) DEFAULT 'platform-inbox' NOT NULL,
  "contact_phone" varchar(32) DEFAULT '' NOT NULL,
  "attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" varchar(16) DEFAULT 'draft' NOT NULL,
  "moderation_reason" varchar(512) DEFAULT '' NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "approved_revision" integer DEFAULT 0 NOT NULL,
  "submitted_at" timestamp with time zone,
  "published_at" timestamp with time zone,
  "reviewed_at" timestamp with time zone,
  "reviewed_by" uuid,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "marketplace_listings_slug_known" CHECK ("marketplace_listings"."marketplace_slug" IN ('gaming','homes','tech','furniture','vehicles','services','fashion','digital')),
  CONSTRAINT "marketplace_listings_status_known" CHECK ("marketplace_listings"."status" IN ('draft','pending','published','rejected','paused','archived')),
  CONSTRAINT "marketplace_listings_role_known" CHECK ("marketplace_listings"."advertiser_role" IN ('owner','seller','broker')),
  CONSTRAINT "marketplace_listings_price_type_known" CHECK ("marketplace_listings"."price_type" IN ('fixed','negotiable','on-request')),
  CONSTRAINT "marketplace_listings_price_shape" CHECK (("marketplace_listings"."price_type" = 'on-request' AND "marketplace_listings"."price_egp" = 0) OR ("marketplace_listings"."price_type" IN ('fixed','negotiable') AND "marketplace_listings"."price_egp" > 0 AND "marketplace_listings"."price_egp" <= 1000000000000)),
  CONSTRAINT "marketplace_listings_governorate_known" CHECK ("marketplace_listings"."governorate" IN ('cairo','giza','alexandria','qalyubia','sharqia','dakahlia','gharbia','monufia','beheira','kafr-el-sheikh','damietta','port-said','ismailia','suez','north-sinai','south-sinai','fayoum','beni-suef','minya','asyut','sohag','qena','luxor','aswan','red-sea','new-valley','matrouh','all')),
  CONSTRAINT "marketplace_listings_nationwide_scope" CHECK ("marketplace_listings"."governorate" <> 'all' OR "marketplace_listings"."marketplace_slug" IN ('gaming','services','digital')),
  CONSTRAINT "marketplace_listings_contact_known" CHECK ("marketplace_listings"."contact_method" IN ('platform-inbox','phone','whatsapp')),
  CONSTRAINT "marketplace_listings_contact_phone_shape" CHECK (("marketplace_listings"."contact_method" = 'platform-inbox' AND "marketplace_listings"."contact_phone" = '') OR ("marketplace_listings"."contact_method" IN ('phone','whatsapp') AND "marketplace_listings"."contact_phone" ~ '^201[0125][0-9]{8}$')),
  CONSTRAINT "marketplace_listings_rejection_reason_required" CHECK ("marketplace_listings"."status" <> 'rejected' OR length(btrim("marketplace_listings"."moderation_reason")) > 0),
  CONSTRAINT "marketplace_listings_published_is_current" CHECK ("marketplace_listings"."status" <> 'published' OR ("marketplace_listings"."approved_revision" > 0 AND "marketplace_listings"."approved_revision" = "marketplace_listings"."revision")),
  CONSTRAINT "marketplace_listings_revisions_positive" CHECK ("marketplace_listings"."revision" >= 1 AND "marketplace_listings"."approved_revision" >= 0 AND "marketplace_listings"."approved_revision" <= "marketplace_listings"."revision"),
  CONSTRAINT "marketplace_listings_archived_shape" CHECK (("marketplace_listings"."status" = 'archived') = ("marketplace_listings"."archived_at" IS NOT NULL))
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "public"."seller_marketplaces" (
  "seller_id" uuid NOT NULL,
  "marketplace_slug" varchar(32) NOT NULL,
  "advertiser_role" varchar(16) DEFAULT 'seller' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "seller_marketplaces_seller_id_marketplace_slug_pk" PRIMARY KEY("seller_id","marketplace_slug"),
  CONSTRAINT "seller_marketplaces_slug_known" CHECK ("seller_marketplaces"."marketplace_slug" IN ('gaming','homes','tech','furniture','vehicles','services','fashion','digital')),
  CONSTRAINT "seller_marketplaces_role_known" CHECK ("seller_marketplaces"."advertiser_role" IN ('owner','seller','broker'))
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "public"."marketplace_listing_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "listing_id" uuid NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  "image_webp" bytea NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "byte_size" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "marketplace_listing_images_position_range" CHECK ("marketplace_listing_images"."position" >= 0 AND "marketplace_listing_images"."position" <= 5),
  CONSTRAINT "marketplace_listing_images_dimensions_valid" CHECK ("marketplace_listing_images"."width" >= 32 AND "marketplace_listing_images"."height" >= 32 AND "marketplace_listing_images"."width" <= 1600 AND "marketplace_listing_images"."height" <= 1600),
  CONSTRAINT "marketplace_listing_images_size_bounded" CHECK ("marketplace_listing_images"."byte_size" > 0 AND "marketplace_listing_images"."byte_size" <= 307200)
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "public"."marketplace_listing_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "listing_id" uuid NOT NULL,
  "actor_id" uuid,
  "actor_role" varchar(16) NOT NULL,
  "action" varchar(24) NOT NULL,
  "from_status" varchar(16),
  "to_status" varchar(16),
  "reason" varchar(512) DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "marketplace_listing_events_role_known" CHECK ("marketplace_listing_events"."actor_role" IN ('seller','owner','system')),
  CONSTRAINT "marketplace_listing_events_action_known" CHECK ("marketplace_listing_events"."action" IN ('created','updated','photo_changed','submitted','approved','rejected','paused','resumed','archived'))
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "public"."marketplace_inquiries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "listing_id" uuid NOT NULL,
  "buyer_user_id" uuid,
  "sender_name" varchar(120) NOT NULL,
  "contact_value" varchar(160) NOT NULL,
  "preferred_contact" varchar(16) DEFAULT 'phone' NOT NULL,
  "message" text NOT NULL,
  "status" varchar(16) DEFAULT 'new' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "marketplace_inquiries_status_known" CHECK ("marketplace_inquiries"."status" IN ('new','read','closed')),
  CONSTRAINT "marketplace_inquiries_preferred_known" CHECK ("marketplace_inquiries"."preferred_contact" IN ('phone','whatsapp','email'))
);
--> statement-breakpoint

-- Foreign keys (added only when absent so re-runs are no-ops) ----------------
DO $$
DECLARE
  fk text[];
  fk_defs text[][] := ARRAY[
    ['marketplace_listings_seller_id_seller_profiles_id_fk', 'marketplace_listings', 'FOREIGN KEY ("seller_id") REFERENCES "public"."seller_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
    ['marketplace_listings_reviewed_by_users_id_fk', 'marketplace_listings', 'FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
    ['seller_marketplaces_seller_id_seller_profiles_id_fk', 'seller_marketplaces', 'FOREIGN KEY ("seller_id") REFERENCES "public"."seller_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
    ['marketplace_listing_images_listing_id_marketplace_listings_id_fk', 'marketplace_listing_images', 'FOREIGN KEY ("listing_id") REFERENCES "public"."marketplace_listings"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
    ['marketplace_listing_events_listing_id_marketplace_listings_id_fk', 'marketplace_listing_events', 'FOREIGN KEY ("listing_id") REFERENCES "public"."marketplace_listings"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
    ['marketplace_listing_events_actor_id_users_id_fk', 'marketplace_listing_events', 'FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
    ['marketplace_inquiries_listing_id_marketplace_listings_id_fk', 'marketplace_inquiries', 'FOREIGN KEY ("listing_id") REFERENCES "public"."marketplace_listings"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
    ['marketplace_inquiries_buyer_user_id_users_id_fk', 'marketplace_inquiries', 'FOREIGN KEY ("buyer_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE NO ACTION']
  ];
BEGIN
  FOREACH fk SLICE 1 IN ARRAY fk_defs LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = 'public' AND c.conname = fk[1]
    ) THEN
      EXECUTE format('ALTER TABLE "public".%I ADD CONSTRAINT %I %s', fk[2], fk[1], fk[3]);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint

-- Indexes -------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "marketplace_listings_public_idx" ON "public"."marketplace_listings" USING btree ("marketplace_slug","status","published_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listings_seller_idx" ON "public"."marketplace_listings" USING btree ("seller_id","status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listings_governorate_idx" ON "public"."marketplace_listings" USING btree ("governorate","marketplace_slug");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listings_category_idx" ON "public"."marketplace_listings" USING btree ("marketplace_slug","category");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listings_attributes_idx" ON "public"."marketplace_listings" USING gin ("attributes");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listings_moderation_idx" ON "public"."marketplace_listings" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seller_marketplaces_slug_idx" ON "public"."seller_marketplaces" USING btree ("marketplace_slug");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "marketplace_listing_images_position_idx" ON "public"."marketplace_listing_images" USING btree ("listing_id","position");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listing_images_listing_idx" ON "public"."marketplace_listing_images" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_listing_events_listing_idx" ON "public"."marketplace_listing_events" USING btree ("listing_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_inquiries_listing_idx" ON "public"."marketplace_inquiries" USING btree ("listing_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_inquiries_status_idx" ON "public"."marketplace_inquiries" USING btree ("status","created_at");--> statement-breakpoint

-- Existing sellers keep their digital-goods hub membership (`gaming`) so the
-- seller portal shows an explicit hub selection instead of an empty set.
INSERT INTO "public"."seller_marketplaces" ("seller_id", "marketplace_slug", "advertiser_role")
SELECT sp."id", 'gaming', 'seller'
FROM "public"."seller_profiles" sp
WHERE sp."is_platform" = false
  AND NOT EXISTS (
    SELECT 1 FROM "public"."seller_marketplaces" sm WHERE sm."seller_id" = sp."id"
  )
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Append-only lifecycle trail ------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."reject_marketplace_listing_event_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'marketplace_listing_events is append-only';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "marketplace_listing_events_immutable_update_delete" ON "public"."marketplace_listing_events";--> statement-breakpoint
CREATE TRIGGER "marketplace_listing_events_immutable_update_delete"
  BEFORE UPDATE OR DELETE ON "public"."marketplace_listing_events"
  FOR EACH ROW EXECUTE FUNCTION "public"."reject_marketplace_listing_event_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "marketplace_listing_events_immutable_truncate" ON "public"."marketplace_listing_events";--> statement-breakpoint
CREATE TRIGGER "marketplace_listing_events_immutable_truncate"
  BEFORE TRUNCATE ON "public"."marketplace_listing_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "public"."reject_marketplace_listing_event_mutation"();
--> statement-breakpoint

-- Row-level security & privilege hardening (same contract as 0011) ------------
DO $$
DECLARE
  tbl text;
  api_role record;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'seller_marketplaces',
    'marketplace_listings',
    'marketplace_listing_images',
    'marketplace_listing_events',
    'marketplace_inquiries'
  ] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON "public".%I FROM PUBLIC', tbl);
    FOR api_role IN
      SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role')
    LOOP
      EXECUTE format('REVOKE ALL ON "public".%I FROM %I', tbl, api_role.rolname);
    END LOOP;
  END LOOP;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."reject_marketplace_listing_event_mutation"() FROM PUBLIC;
