import assert from "node:assert/strict";
import { openDisplayName, userEmailWhere } from "../src/lib/security/user-pii";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import {
  categories,
  emailVerificationCodes,
  orderItems,
  orders,
  products,
  sellerProfiles,
  users,
} from "../src/lib/db/schema";
import { parseOrderReference } from "../src/lib/validation";
import { revealOrderCodesInTransaction } from "../src/lib/security/fulfillment-reveal";
import { registerEmailAccount } from "../src/lib/security/registration";
import { allocateFulfillmentCodesInTransaction } from "../src/lib/marketplace/vault-allocation";
import { importVaultCodes } from "../src/lib/marketplace/vault-stock";
import type { VaultKeyMaterial } from "../src/lib/security/vault-crypto";
import {
  createSellerApplication,
  findStoreSlugOwner,
  updatePendingSellerApplication,
} from "../src/lib/marketplace/seller-store";
import { isReservedStoreSlug, sellerApplySchema } from "../src/lib/marketplace/seller-validation";
import { PUBLIC_PRODUCT_VISIBILITY } from "../src/lib/marketplace/product-visibility";
import { classifyRequestPath, isBrowserSubresource } from "../src/lib/security/threat-policy";
import { safeReturnPath } from "../src/lib/security/auth-core";

/**
 * Audit hardening (S-01 / S-26 follow-up) — real-engine proofs.
 *
 * Each case here corresponds to a defect found in the production audit:
 * the reveal endpoint that rejected every real order id, the unverified-email
 * squat, reserved store slugs that were never enforced, lecture of unpublished
 * listings and suspended sellers, promos that were not public, and the
 * database privilege surface.
 */

const MATERIAL: VaultKeyMaterial = {
  masterKeyId: "audit-key-a",
  masterKey: Buffer.alloc(32, 0x51),
  pepper: Buffer.from("0123456789abcdef0123456789abcdef", "utf8"),
  source: "env",
};

type Database = NodePgDatabase<typeof schema>;

async function freshDatabase() {
  const client = new PGlite();
  const database = drizzlePglite(client, { schema }) as unknown as Database;
  await migrate(drizzlePglite(client, { schema }), {
    migrationsFolder: path.join(process.cwd(), "drizzle"),
  });
  return { client, database };
}

const SOURCE = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

/* ------------------------------------------------------------------ */
/* 1. Order references: UUID *and* the printed order number            */
/* ------------------------------------------------------------------ */

test("an order reference accepts a five-group UUID and the printed EV- number", () => {
  const id = "3f0a4c2e-9b1d-4c77-8a2e-5d6f7a8b9c0d";
  assert.deepEqual(parseOrderReference(id), { kind: "id", value: id });

  const number = "EV-8K3M2PQR7TYZ";
  assert.deepEqual(parseOrderReference(number), { kind: "number", value: number });

  // The four-group shape is exactly the defect the endpoint shipped with: it
  // matched no real UUID, so every reveal answered 404.
  assert.equal(parseOrderReference("3f0a4c2e-9b1d-4c77-8a2e5d6f7a8b9c0d"), null);
  assert.equal(parseOrderReference("../../etc/passwd"), null);
  assert.equal(parseOrderReference(""), null);
  assert.equal(parseOrderReference("EV-"), null);
});

test("reveal resolves the order number as well as the id, and only for its owner", async () => {
  const { client, database } = await freshDatabase();
  try {
    const [category] = await database
      .insert(categories)
      .values({ slug: "audit-cat", name: "Audit" })
      .returning();
    const [product] = await database
      .insert(products)
      .values({
        slug: "audit-product",
        name: "Audit product",
        description: "test",
        priceCents: 900,
        categoryId: category!.id,
        stock: 5,
      })
      .returning();
    const [owner] = await database
      .insert(users)
      .values({ email: "owner@example.com", displayName: "Owner" })
      .returning();
    const [stranger] = await database
      .insert(users)
      .values({ email: "stranger@example.com", displayName: "Stranger" })
      .returning();

    await importVaultCodes(database, {
      productId: product!.id,
      codes: ["AUDIT-CODE-1", "AUDIT-CODE-2"],
      material: MATERIAL,
    });

    async function paidOrder(orderNumber: string) {
      const [order] = await database
        .insert(orders)
        .values({
          userId: owner!.id,
          orderNumber,
          status: "paid",
          customerName: "Owner",
          email: "owner@example.com",
          addressLine1: "",
          addressLine2: "",
          city: "",
          postalCode: "",
          country: "",
          subtotalCents: 900,
          shippingCents: 0,
          totalCents: 900,
        })
        .returning();
      const [item] = await database
        .insert(orderItems)
        .values({
          orderId: order!.id,
          productId: product!.id,
          productName: "Audit product",
          productNameAr: "",
          unitPriceCents: 900,
          quantity: 1,
        })
        .returning();
      await allocateFulfillmentCodesInTransaction(database, item!.id, 1, MATERIAL);
      return order!;
    }

    // Decryption is injected, so this proves the *lookup*: id form…
    const byId = await paidOrder("EV-BYID0000001");
    const revealedById = await database.transaction((tx) =>
      revealOrderCodesInTransaction(tx, byId.id, owner!.id, () => "CODE"),
    );
    assert.deepEqual(revealedById, ["CODE"]);

    // …and the buyer-visible number that `/checkout/success` puts in the URL.
    const byNumber = await paidOrder("EV-BYNUMBER002");
    const revealedByNumber = await database.transaction((tx) =>
      revealOrderCodesInTransaction(tx, byNumber.orderNumber, owner!.id, () => "CODE"),
    );
    assert.deepEqual(revealedByNumber, ["CODE"]);

    // Ownership is part of the predicate in both forms.
    const strangerById = await database.transaction((tx) =>
      revealOrderCodesInTransaction(tx, byNumber.id, stranger!.id, () => "CODE"),
    );
    assert.deepEqual(strangerById, []);
  } finally {
    await client.close();
  }
});

/* ------------------------------------------------------------------ */
/* 2. Unverified-email squatting                                       */
/* ------------------------------------------------------------------ */

test("an unverified row is re-claimed by the mailbox owner, and never inside the cooldown", async () => {
  const { client, database } = await freshDatabase();
  try {
    const email = "victim@example.com";
    const t0 = new Date("2026-01-01T00:00:00.000Z");

    // The attacker pre-registers the victim's address with their own password.
    const attacker = await registerEmailAccount(database, {
      displayName: "Attacker",
      email,
      passwordHash: "scrypt$attacker",
      role: "customer",
      now: t0,
    });
    assert.equal(attacker.status, "created");
    if (attacker.status !== "created") return;
    await database.insert(emailVerificationCodes).values({
      userId: attacker.userId,
      codeHash: "a".repeat(64),
      expiresAt: new Date(t0.getTime() + 600_000),
      sentAt: t0,
    });

    // Seconds later the real owner registers: the code in flight protects the
    // window, so nothing is rewritten.
    const tooSoon = await registerEmailAccount(database, {
      displayName: "Victim",
      email,
      passwordHash: "scrypt$victim",
      role: "customer",
      now: new Date(t0.getTime() + 30_000),
    });
    assert.equal(tooSoon.status, "cooldown");
    const [duringCooldown] = await database
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(userEmailWhere(email));
    assert.equal(duringCooldown?.passwordHash, "scrypt$attacker");

    // Outside the cooldown the address is claimed: the password hash and the
    // display name are replaced and the attacker's code is destroyed.
    const reclaimed = await registerEmailAccount(database, {
      displayName: "Victim",
      email,
      passwordHash: "scrypt$victim",
      role: "customer",
      now: new Date(t0.getTime() + 120_000),
    });
    assert.equal(reclaimed.status, "reclaimed");
    const [after] = await database
      .select({
        id: users.id,
        passwordHash: users.passwordHash,
        displayName: users.displayName,
        displayNameCiphertext: users.displayNameCiphertext,
      })
      .from(users)
      .where(userEmailWhere(email));
    assert.equal(after?.passwordHash, "scrypt$victim");
    // The display name is sealed (S-27): the plaintext column is empty and the
    // owner-visible value comes from the authenticated envelope.
    assert.equal(after?.displayName, "");
    assert.equal(openDisplayName(after!), "Victim");
    const codes = await database
      .select()
      .from(emailVerificationCodes)
      .where(eq(emailVerificationCodes.userId, after!.id));
    assert.equal(codes.length, 0, "the pre-registered verification code is gone");
  } finally {
    await client.close();
  }
});

test("a verified or Google-linked account is never rewritten by a registration", async () => {
  const { client, database } = await freshDatabase();
  try {
    const [verified] = await database
      .insert(users)
      .values({
        email: "verified@example.com",
        displayName: "Verified",
        passwordHash: "scrypt$original",
        emailVerifiedAt: new Date("2025-01-01T00:00:00.000Z"),
      })
      .returning();
    const outcome = await registerEmailAccount(database, {
      displayName: "Someone else",
      email: "verified@example.com",
      passwordHash: "scrypt$attacker",
      role: "customer",
    });
    assert.equal(outcome.status, "existing");
    const [row] = await database
      .select({ passwordHash: users.passwordHash, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, verified!.id));
    assert.equal(row?.passwordHash, "scrypt$original");
    assert.equal(row?.displayName, "Verified");

    await database.insert(users).values({
      email: "google@example.com",
      displayName: "Google",
      googleSub: "google-sub-1",
    });
    const googleOutcome = await registerEmailAccount(database, {
      displayName: "Impostor",
      email: "google@example.com",
      passwordHash: "scrypt$attacker",
      role: "customer",
    });
    assert.equal(googleOutcome.status, "existing");
    const [googleRow] = await database
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(userEmailWhere("google@example.com"));
    assert.equal(googleRow?.passwordHash, null, "a Google-only account gains no password");
  } finally {
    await client.close();
  }
});

/* ------------------------------------------------------------------ */
/* 3. Reserved store slugs                                             */
/* ------------------------------------------------------------------ */

test("reserved store slugs are refused and cannot be normalized around", async () => {
  for (const slug of ["admin", "ADMIN", " e-vora ", "E_Vora", "platform", "api"]) {
    assert.equal(isReservedStoreSlug(slug), true, slug);
  }
  assert.equal(isReservedStoreSlug("cairo-keys"), false);

  const { client, database } = await freshDatabase();
  try {
    const [user] = await database
      .insert(users)
      .values({ email: "merchant@example.com", displayName: "Merchant" })
      .returning();
    const application = sellerApplySchema.parse({
      storeName: "Sneaky Store",
      storeSlug: "evora",
      storeDescription: "",
      phone: "+20 100 000 0000",
      country: "eg",
      termsAccepted: true,
    });
    const reserved = await createSellerApplication(database, {
      userId: user!.id,
      application,
    });
    assert.deepEqual(reserved, { ok: false, error: "SLUG_RESERVED" });
    // Only the platform profile seeded by `0004` exists: nothing was written
    // for the reserved slug, and the applicant owns no storefront.
    const owned = await database
      .select()
      .from(sellerProfiles)
      .where(eq(sellerProfiles.userId, user!.id));
    assert.deepEqual(owned, []);
    const reservedRow = await database
      .select()
      .from(sellerProfiles)
      .where(eq(sellerProfiles.storeSlug, "evora"));
    assert.deepEqual(reservedRow, []);
  } finally {
    await client.close();
  }
});

test("merchant signup reserves the slug before it decides anything about the email", () => {
  const source = SOURCE("src/app/api/auth/email/register/route.ts");
  const slugGate = source.indexOf("isReservedStoreSlug");
  const slugLookup = source.indexOf("findStoreSlugOwner");
  const accountClaim = source.indexOf("registerEmailAccount");
  assert.ok(slugGate > 0 && slugLookup > 0 && accountClaim > 0);
  // The enumeration fix: slug availability is answered before the account
  // lookup, so "taken" is identical for a new and an existing address.
  assert.ok(slugGate < accountClaim, "reserved check happens before the account claim");
  assert.ok(slugLookup < accountClaim, "slug lookup happens before the account claim");
  assert.match(source, /SELLER_SLUG_TAKEN", 409/);
  assert.match(source, /SELLER_SLUG_RESERVED", 409/);
});

test("a pending application can be refreshed, a decided one cannot", async () => {
  const { client, database } = await freshDatabase();
  try {
    const [user] = await database
      .insert(users)
      .values({ email: "refresh@example.com", displayName: "Merchant" })
      .returning();
    const first = sellerApplySchema.parse({
      storeName: "Old name",
      storeSlug: "old-name",
      storeDescription: "",
      phone: "+20 100 000 0000",
      country: "EG",
      termsAccepted: true,
    });
    const created = await createSellerApplication(database, { userId: user!.id, application: first });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const second = sellerApplySchema.parse({
      storeName: "New name",
      storeSlug: "new-name",
      storeDescription: "Updated",
      phone: "+20 100 000 0001",
      country: "EG",
      termsAccepted: true,
    });
    const refreshed = await updatePendingSellerApplication(database, {
      sellerId: created.seller.id,
      application: second,
    });
    assert.equal(refreshed.ok, true);
    if (refreshed.ok) assert.equal(refreshed.seller.storeSlug, "new-name");
    assert.equal(await findStoreSlugOwner(database, "new-name"), created.seller.id);

    await database
      .update(sellerProfiles)
      .set({ status: "approved", approvedAt: new Date() })
      .where(eq(sellerProfiles.id, created.seller.id));
    const afterApproval = await updatePendingSellerApplication(database, {
      sellerId: created.seller.id,
      application: first,
    });
    assert.deepEqual(afterApproval, { ok: false, error: "NOT_PENDING" });
  } finally {
    await client.close();
  }
});

/* ------------------------------------------------------------------ */
/* 4. Storefront visibility                                            */
/* ------------------------------------------------------------------ */

test("only published listings from the platform or an approved seller are visible", async () => {
  const { client, database } = await freshDatabase();
  try {
    const [category] = await database
      .insert(categories)
      .values({ slug: "visibility", name: "Visibility" })
      .returning();
    const sellerAccounts = await database
      .insert(users)
      .values([
        { email: "approved@example.com", displayName: "Approved seller" },
        { email: "pending@example.com", displayName: "Pending seller" },
        { email: "suspended@example.com", displayName: "Suspended seller" },
      ])
      .returning({ id: users.id, email: users.email });
    const sellerId = (email: string) =>
      sellerAccounts.find((row) => row.email === email)!.id;

    const [approved] = await database
      .insert(sellerProfiles)
      .values({
        userId: sellerId("approved@example.com"),
        storeName: "Approved",
        storeSlug: "approved",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "approved",
        termsAcceptedAt: new Date(),
      })
      .returning();
    const [pending] = await database
      .insert(sellerProfiles)
      .values({
        userId: sellerId("pending@example.com"),
        storeName: "Pending",
        storeSlug: "pending",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "pending",
        termsAcceptedAt: new Date(),
      })
      .returning();
    const [suspended] = await database
      .insert(sellerProfiles)
      .values({
        userId: sellerId("suspended@example.com"),
        storeName: "Suspended",
        storeSlug: "suspended",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "suspended",
        termsAcceptedAt: new Date(),
      })
      .returning();

    const base = {
      description: "test",
      priceCents: 500,
      categoryId: category!.id,
      stock: 3,
    };
    await database.insert(products).values([
      { ...base, slug: "platform-live", name: "Platform live", sellerId: null, isActive: true },
      { ...base, slug: "platform-draft", name: "Platform draft", sellerId: null, isActive: false },
      { ...base, slug: "approved-live", name: "Approved live", sellerId: approved!.id, isActive: true },
      { ...base, slug: "approved-draft", name: "Approved draft", sellerId: approved!.id, isActive: false },
      { ...base, slug: "pending-live", name: "Pending live", sellerId: pending!.id, isActive: true },
      { ...base, slug: "suspended-live", name: "Suspended live", sellerId: suspended!.id, isActive: true },
    ]);

    const visible = await database
      .select({ slug: products.slug })
      .from(products)
      .where(PUBLIC_PRODUCT_VISIBILITY)
      .orderBy(products.slug);
    assert.deepEqual(
      visible.map((row) => row.slug),
      ["approved-live", "platform-live"],
      "a pending or suspended seller is off the storefront even when published",
    );

    // The same predicate gates quantity changes and checkout.
    const cart = SOURCE("src/lib/db/cart-operations.ts");
    assert.match(cart, /PUBLIC_PRODUCT_VISIBILITY/);
    const checkout = SOURCE("src/lib/db/demo-order.ts");
    assert.match(checkout, /PUBLIC_PRODUCT_VISIBILITY/);
    assert.match(checkout, /status: "unavailable"/);
  } finally {
    await client.close();
  }
});

test("a sealed vault shortfall answers 409 instead of escaping as a 500", () => {
  const source = SOURCE("src/lib/db/demo-order.ts");
  assert.match(source, /INSUFFICIENT_FULFILLMENT_INVENTORY/);
  assert.match(source, /status: "insufficient-stock"/);
  const route = SOURCE("src/app/api/checkout/route.ts");
  assert.match(route, /"INSUFFICIENT_STOCK", 409/);
  assert.match(route, /"PRODUCT_UNAVAILABLE", 409/);
});

/* ------------------------------------------------------------------ */
/* 5. Promo visibility                                                 */
/* ------------------------------------------------------------------ */

test("only started, explicitly public promo codes are advertised", () => {
  const catalog = SOURCE("src/lib/catalog.ts");
  const start = catalog.indexOf("getActivePublicPromos");
  assert.ok(start > 0);
  const body = catalog.slice(start, start + 1400);
  assert.match(body, /promoCodes\.isPublic, true/, "private/VIP promos stay private");
  assert.match(body, /lte\(promoCodes\.startsAt, now\)/, "scheduled promos wait for their start");
  assert.match(body, /promoCodes\.isActive, true/);
});

/* ------------------------------------------------------------------ */
/* 6. Database privilege surface (0011)                                */
/* ------------------------------------------------------------------ */

test("0011 enables RLS on every public table and guards the ledger against TRUNCATE", async () => {
  const { client } = await freshDatabase();
  try {
    const { rows } = await client.query<{ tablename: string; relrowsecurity: boolean }>(
      `SELECT c.relname AS tablename, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname`,
    );
    assert.ok(rows.length >= 27, `expected the 27 public tables, saw ${rows.length}`);
    for (const row of rows) {
      assert.equal(row.relrowsecurity, true, `${row.tablename} must have RLS enabled`);
    }

    const triggers = await client.query<{ tgname: string }>(
      `SELECT t.tgname FROM pg_trigger t
       WHERE t.tgrelid = 'public.wallet_ledger'::regclass AND NOT t.tgisinternal`,
    );
    const names = triggers.rows.map((row) => row.tgname);
    assert.ok(names.includes("wallet_ledger_immutable_truncate"), names.join(","));

    let truncated = false;
    try {
      await client.query("TRUNCATE public.wallet_ledger");
      truncated = true;
    } catch {
      // expected: the ledger is append-only
    }
    assert.equal(truncated, false, "wallet_ledger cannot be truncated");
  } finally {
    await client.close();
  }
});

test("the integration reset can lift the ledger guard and restores it", async () => {
  // `tests/postgres-behaviour.test.ts` truncates a disposable database between
  // tests. That reset must be able to empty `wallet_ledger` without weakening
  // the guard for anything that runs afterwards.
  const { client } = await freshDatabase();
  try {
    const reset = SOURCE("tests/postgres-behaviour.test.ts");
    assert.match(reset, /ALTER TABLE wallet_ledger DISABLE TRIGGER USER/);
    assert.match(reset, /ALTER TABLE wallet_ledger ENABLE TRIGGER USER/);
    // The enable must sit in a `finally` so a failed truncate cannot leave the
    // guard lifted.
    const disable = reset.indexOf("DISABLE TRIGGER USER");
    const enable = reset.indexOf("ENABLE TRIGGER USER");
    assert.ok(disable < enable);
    assert.match(reset.slice(disable, enable), /try \{/);

    await client.query("ALTER TABLE public.wallet_ledger DISABLE TRIGGER USER");
    await client.query("TRUNCATE public.wallet_ledger");
    await client.query("ALTER TABLE public.wallet_ledger ENABLE TRIGGER USER");

    const triggers = await client.query<{ tgname: string; tgenabled: string }>(
      `SELECT t.tgname, t.tgenabled
       FROM pg_trigger t
       WHERE t.tgrelid = 'public.wallet_ledger'::regclass AND NOT t.tgisinternal`,
    );
    assert.equal(triggers.rows.length, 2);
    assert.deepEqual(
      triggers.rows.map((row) => row.tgenabled),
      ["O", "O"],
      "both ledger triggers must be enabled again",
    );

    let truncatedAgain = false;
    try {
      await client.query("TRUNCATE public.wallet_ledger");
      truncatedAgain = true;
    } catch {
      // expected: the guard is back
    }
    assert.equal(truncatedAgain, false);
  } finally {
    await client.close();
  }
});

test("0011 revokes the API-role surface without dropping data", () => {
  const sql = SOURCE("drizzle/0011_rls_and_privilege_hardening.sql");
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON SCHEMA public FROM PUBLIC/);
  assert.match(sql, /REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC/);
  assert.match(sql, /'anon', 'authenticated', 'service_role'/);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.reject_wallet_ledger_mutation\(\) FROM PUBLIC/);
  assert.match(sql, /BEFORE TRUNCATE ON public\.wallet_ledger/);
  // Additive only: no table, column or row is removed.
  assert.doesNotMatch(sql, /DROP\s+TABLE/i);
  assert.doesNotMatch(sql, /DROP\s+COLUMN/i);
  assert.doesNotMatch(sql, /^\s*(DELETE\s+FROM|UPDATE\s)/im);
  assert.doesNotMatch(sql, /TRUNCATE\s+public\./i);
});

/* ------------------------------------------------------------------ */
/* 7. Proxy / threat-shield framing                                    */
/* ------------------------------------------------------------------ */

test("a browser subresource load is never counted as a scanner strike", () => {
  const image = new Headers({ "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors" });
  const navigation = new Headers({ "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" });
  const bot = new Headers({});
  assert.equal(isBrowserSubresource(image), true);
  assert.equal(isBrowserSubresource(navigation), false);
  assert.equal(isBrowserSubresource(bot), false);

  const proxy = SOURCE("src/proxy.ts");
  assert.match(proxy, /isBrowserSubresource\(request\.headers\)/);
  // Prefetch must not have a way around the shield.
  assert.doesNotMatch(proxy, /next-router-prefetch/);
  assert.match(proxy, /"\/reset-password"/);
  assert.match(proxy, /"\/forgot-password"/);

  // `returnTo` can no longer bounce a visitor into a trapped path.
  assert.equal(safeReturnPath("/.env"), "/account");
  assert.equal(safeReturnPath("/admin/users"), "/account");
  assert.equal(safeReturnPath("/account/orders?tab=open"), "/account/orders?tab=open");
  assert.equal(classifyRequestPath("/.env").action, "trap");
});

test("threat telemetry stores no raw address and never lets tier 2 mask tier 1", () => {
  const shield = SOURCE("src/lib/security/threat-shield.ts");
  assert.doesNotMatch(shield, /truncate\(actor\.ip/, "the raw IP must never be persisted");
  assert.match(shield, /signalTier\(signal\)\}`/, "the write throttle is scoped per tier");

  const rateLimit = SOURCE("src/lib/security/rate-limit.ts");
  assert.match(rateLimit, /createHmac\("sha256", getAuthSecret\(\)\)/);
  assert.doesNotMatch(rateLimit, /createHash\("sha256"\)/);
});

test("client IP hops keep their positions so a malformed entry cannot shift the trusted slot", () => {
  const source = SOURCE("src/lib/security/client-ip.ts");
  assert.doesNotMatch(source, /\.filter\(\(part\): part is string/);
  assert.match(source, /return normalizeIp\(entries\[index\]\)/);
});

/* ------------------------------------------------------------------ */
/* 8. Session hygiene                                                  */
/* ------------------------------------------------------------------ */

test("a credential change invalidates every half-finished login", () => {
  const session = SOURCE("src/lib/security/account-session.ts");
  assert.match(session, /pendingTwoFactorChallenges/);
  assert.match(session, /export function sessionUserAgent/);
  const reset = SOURCE("src/lib/security/password-reset.ts");
  assert.match(reset, /pendingTwoFactorChallenges/);
  const google = SOURCE("src/app/api/auth/google/callback/route.ts");
  assert.match(google, /pendingTwoFactorChallenges/);
  assert.match(google, /recordThreat\(request, "state_tampering"/);
  assert.match(google, /recordSecurityEvent\("google_linked"/);
});

test("the wallet webhook is rate limited, ban-checked and cannot overflow the balance", () => {
  const route = SOURCE("src/app/api/webhooks/wallet-topup/route.ts");
  assert.match(route, /enforceRateLimit\("wallet-topup"/);
  assert.match(route, /activeBanForRequest\(req\)/);
  assert.match(route, /recordThreat\(req, "state_tampering"/);
  assert.match(route, /WALLET_BALANCE_OVERFLOW/);
  assert.match(route, /INT4_MAX/);
});

test("an empty dispute resolution note is a typed outcome, not a CHECK violation", () => {
  const disputes = SOURCE("src/lib/marketplace/disputes.ts");
  assert.match(disputes, /NOTE_REQUIRED/);
  // The resolution path still writes the note it validated.
  assert.match(disputes, /resolutionNote: note/);
  assert.match(disputes, /if \(note\.length < 3\) return \{ ok: false, error: "NOTE_REQUIRED" \}/);
});
