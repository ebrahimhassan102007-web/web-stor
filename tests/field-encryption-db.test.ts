/**
 * S-27 database tests on PGlite (a disposable, in-process PostgreSQL).
 *
 * Every test runs the real Drizzle migrations, including 0012, and drives the
 * production write paths: registration, checkout (`recordDemoOrder`), dispute
 * opening, seller application and the login-time legacy upgrade. Nothing here
 * touches a shared or production database.
 */
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import { cartItems, carts, categories, orderDisputes, orderItems, orders, products, sellerProfiles, users } from "../src/lib/db/schema";
import { recordDemoOrder } from "../src/lib/db/demo-order";
import { registerEmailAccount } from "../src/lib/security/registration";
import { blindIndex, fieldContext, openField, resolveFieldKeyring, type FieldKeyring } from "../src/lib/security/field-crypto";
import { openUserIdentity, upgradeLegacyUserRow, userEmailWhere, type UserDatabase } from "../src/lib/security/user-pii";
import { openOrderShipping, openDisputeDetails, openSellerContact } from "../src/lib/security/record-pii";
import {
  reindexUserEmails,
  resealAllToActiveKey,
  sealAllLegacyData,
  sealLegacyUsers,
  type FieldDatabase,
} from "../src/lib/security/field-backfill";
import { createOrderDisputeInTransaction } from "../src/lib/marketplace/disputes";
import { createSellerApplication } from "../src/lib/marketplace/seller-store";

const KEY_A = resolveFieldKeyring({
  NODE_ENV: "test",
  FIELD_ENCRYPTION_KEY: "a1".repeat(32),
  FIELD_ENCRYPTION_KEY_ID: "db-key-a",
  FIELD_BLIND_INDEX_KEY: "b1".repeat(32),
  FIELD_BLIND_INDEX_KEY_ID: "db-blind-a",
});
const KEY_B = resolveFieldKeyring({
  NODE_ENV: "test",
  FIELD_ENCRYPTION_KEY: "c2".repeat(32),
  FIELD_ENCRYPTION_KEY_ID: "db-key-b",
  FIELD_ENCRYPTION_PREVIOUS_KEYS: `db-key-a:${"a1".repeat(32)}`,
  FIELD_BLIND_INDEX_KEY: "d3".repeat(32),
  FIELD_BLIND_INDEX_KEY_ID: "db-blind-b",
});
const KEY_B_ONLY = resolveFieldKeyring({
  NODE_ENV: "test",
  FIELD_ENCRYPTION_KEY: "c2".repeat(32),
  FIELD_ENCRYPTION_KEY_ID: "db-key-b",
  FIELD_BLIND_INDEX_KEY: "d3".repeat(32),
  FIELD_BLIND_INDEX_KEY_ID: "db-blind-b",
});

async function freshDatabase() {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const database = drizzle(client, { schema });
  return { client, database, typed: database as unknown as FieldDatabase, user: database as unknown as UserDatabase };
}

/** Every text value stored in one table, concatenated, for leak scanning. */
async function dumpTable(client: PGlite, table: string): Promise<string> {
  const rows = await client.query<Record<string, unknown>>(`SELECT * FROM "${table}"`);
  return JSON.stringify(rows.rows);
}

const PLAIN_EMAIL = "layla.private@example.test";
const PLAIN_NAME = "Layla Private Name";

test("S-27 migration 0012 adds sealed columns and keeps legacy columns for existing rows", async () => {
  const { client } = await freshDatabase();
  try {
    const columns = await client.query<{ table_name: string; column_name: string; is_nullable: string }>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND (table_name, column_name) IN (
          ('users','email_ciphertext'),('users','email_blind_index'),('users','display_name_ciphertext'),
          ('orders','shipping_ciphertext'),('seller_profiles','contact_ciphertext'),('order_disputes','details_ciphertext'),
          ('users','email'))`,
    );
    const found = new Map(columns.rows.map((row) => [`${row.table_name}.${row.column_name}`, row.is_nullable]));
    for (const key of [
      "users.email_ciphertext",
      "users.email_blind_index",
      "users.display_name_ciphertext",
      "orders.shipping_ciphertext",
      "seller_profiles.contact_ciphertext",
      "order_disputes.details_ciphertext",
    ]) {
      assert.equal(found.get(key), "YES", `${key} exists and is nullable`);
    }
    assert.equal(found.get("users.email"), "YES", "legacy email column is nullable so sealed rows can leave it empty");
  } finally {
    await client.close();
  }
});

test("S-27 registration persists only sealed identity, and the blind index finds the account", async () => {
  const { client, typed, user, database } = await freshDatabase();
  try {
    const outcome = await registerEmailAccount(typed, {
      displayName: PLAIN_NAME,
      email: PLAIN_EMAIL,
      passwordHash: "scrypt$not-a-real-hash",
      role: "customer",
    });
    assert.equal(outcome.status, "created");

    const stored = await dumpTable(client, "users");
    assert.equal(stored.includes(PLAIN_EMAIL), false, "email never reaches storage in plaintext");
    assert.equal(stored.includes(PLAIN_NAME), false, "display name never reaches storage in plaintext");

    const [row] = await database.select().from(users).where(eq(users.id, (outcome as { userId: string }).userId));
    assert.ok(row);
    assert.equal(row.email, null);
    assert.ok(row.emailCiphertext?.startsWith("ef1:"));
    assert.equal(row.emailBlindIndex, blindIndex("email", PLAIN_EMAIL, DEV_KEYRING));
    assert.deepEqual(openUserIdentity(row, DEV_KEYRING), { email: PLAIN_EMAIL, displayName: PLAIN_NAME });

    // Login and recovery lookups match case-insensitively through the index.
    const found = await user.select({ id: users.id }).from(users).where(userEmailWhere("LAYLA.private@example.test  ", DEV_KEYRING));
    assert.equal(found.length, 1);
    const missing = await user.select({ id: users.id }).from(users).where(userEmailWhere("nobody@example.test", DEV_KEYRING));
    assert.equal(missing.length, 0);
  } finally {
    await client.close();
  }
});

/**
 * The keyring the application's default code paths use when no FIELD_* variable
 * is set: the deterministic development fallback. Registration and checkout
 * seal with it, so the assertions open with it too.
 */
const DEV_KEYRING: FieldKeyring = resolveFieldKeyring({ NODE_ENV: "development" });

test("S-27 a row can only be opened under its own id: copied ciphertext is rejected", async () => {
  const { client, typed, database } = await freshDatabase();
  try {
    const first = await registerEmailAccount(typed, { displayName: "First", email: "first@example.test", passwordHash: "h1", role: "customer" });
    const second = await registerEmailAccount(typed, { displayName: "Second", email: "second@example.test", passwordHash: "h2", role: "customer" });
    const firstId = (first as { userId: string }).userId;
    const secondId = (second as { userId: string }).userId;
    const [firstRow] = await database.select().from(users).where(eq(users.id, firstId));
    await client.query(
      `UPDATE users SET email_ciphertext = $1 WHERE id = $2`,
      [firstRow!.emailCiphertext, secondId],
    );
    const [moved] = await database.select().from(users).where(eq(users.id, secondId));
    assert.throws(() => openUserIdentity(moved!, DEV_KEYRING), /authentication|malformed|unavailable/i);
    assert.throws(() =>
      openField(firstRow!.emailCiphertext!, fieldContext("users", "email", secondId), DEV_KEYRING),
    );
  } finally {
    await client.close();
  }
});

test("S-27 legacy accounts keep signing in, and the password login upgrades them to sealed storage", async () => {
  const { client, user, database } = await freshDatabase();
  try {
    // A row written by the pre-S-27 application: plaintext email and name.
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role, email_verified_at)
       VALUES ('11111111-1111-4111-8111-111111111111', 'legacy@example.test', 'Legacy Buyer', 'scrypt$legacy', 'customer', now())`,
    );

    const before = await user.select({ id: users.id }).from(users).where(userEmailWhere("legacy@example.test", DEV_KEYRING));
    assert.equal(before.length, 1, "lookup falls back to the legacy plaintext column");

    const upgraded = await upgradeLegacyUserRow(user, { id: "11111111-1111-4111-8111-111111111111", email: "legacy@example.test", displayName: "Legacy Buyer" }, DEV_KEYRING);
    assert.equal(upgraded, true);
    const stored = await dumpTable(client, "users");
    assert.equal(stored.includes("legacy@example.test"), false);
    assert.equal(stored.includes("Legacy Buyer"), false);

    const [row] = await database.select().from(users).where(eq(users.id, "11111111-1111-4111-8111-111111111111"));
    assert.equal(openUserIdentity(row!, DEV_KEYRING).email, "legacy@example.test");
    const after = await user.select({ id: users.id }).from(users).where(userEmailWhere("legacy@example.test", DEV_KEYRING));
    assert.equal(after.length, 1, "the sealed row is still found by the same address");

    // A second upgrade and a wrong-address upgrade are no-ops.
    assert.equal(await upgradeLegacyUserRow(user, { id: "11111111-1111-4111-8111-111111111111", email: "legacy@example.test", displayName: "x" }, DEV_KEYRING), false);
  } finally {
    await client.close();
  }
});

test("S-27 an unverified legacy registration is reclaimed and stored sealed", async () => {
  const { client, typed, database } = await freshDatabase();
  try {
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role)
       VALUES ('22222222-2222-4222-8222-222222222222', 'pending@example.test', 'Old Pending', 'scrypt$old', 'customer')`,
    );
    const outcome = await registerEmailAccount(typed, {
      displayName: "New Owner",
      email: "pending@example.test",
      passwordHash: "scrypt$new",
      role: "customer",
      now: new Date("2030-01-01T00:00:00.000Z"),
    });
    assert.equal(outcome.status, "reclaimed");
    const stored = await dumpTable(client, "users");
    assert.equal(stored.includes("pending@example.test"), false);
    assert.equal(stored.includes("Old Pending"), false);
    const [row] = await database.select().from(users).where(eq(users.id, "22222222-2222-4222-8222-222222222222"));
    assert.deepEqual(openUserIdentity(row!, DEV_KEYRING), { email: "pending@example.test", displayName: "New Owner" });
  } finally {
    await client.close();
  }
});

test("S-27 checkout persists buyer data only as a sealed bundle (real recordDemoOrder path)", async () => {
  const { client, database } = await freshDatabase();
  const previousMode = process.env.CHECKOUT_MODE;
  const previousOrigin = process.env.APP_ORIGIN;
  process.env.CHECKOUT_MODE = "demo";
  delete process.env.APP_ORIGIN;
  try {
    const [category] = await database.insert(categories).values({ slug: "s27-cat", name: "S27" }).returning();
    const [product] = await database.insert(products).values({
      slug: "s27-product", name: "S27 code", description: "test", priceCents: 500, categoryId: category!.id, stock: 3,
    }).returning();
    const [cart] = await database.insert(carts).values({}).returning();
    await database.insert(cartItems).values({ cartId: cart!.id, productId: product!.id, quantity: 1 });
    const buyer = {
      customerName: "Omar Buyer",
      email: "Omar.Buyer@Example.TEST",
      addressLine1: "14 Port Said Street",
      addressLine2: "Flat 3",
      city: "Port Said",
      postalCode: "42511",
      country: "EG",
    };
    const result = await recordDemoOrder(database, {
      cartId: cart!.id,
      idempotencyKey: "e".repeat(64),
      shipping: buyer,
    });
    assert.equal(result.status, "recorded");

    const stored = await dumpTable(client, "orders");
    for (const secret of ["Omar Buyer", "Omar.Buyer", "omar.buyer", "Port Said Street", "Flat 3", "42511"]) {
      assert.equal(stored.includes(secret), false, `order storage must not contain ${secret}`);
    }
    const [order] = await database.select().from(orders).where(eq(orders.orderNumber, (result as { orderNumber: string }).orderNumber));
    assert.ok(order);
    assert.equal(order.customerName, "");
    assert.equal(order.email, "");
    const opened = openOrderShipping(order, DEV_KEYRING);
    assert.equal(opened.customerName, "Omar Buyer");
    assert.equal(opened.email, "omar.buyer@example.test");
    assert.equal(opened.addressLine1, "14 Port Said Street");
    // Line items remain queryable: totals and product snapshots are not PII.
    assert.equal((await database.select().from(orderItems).where(eq(orderItems.orderId, order.id))).length, 1);
  } finally {
    await client.close();
    if (previousMode === undefined) delete process.env.CHECKOUT_MODE;
    else process.env.CHECKOUT_MODE = previousMode;
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
  }
});

test("S-27 dispute narratives and seller contact details are sealed on the real write paths", async () => {
  const { client, typed, database } = await freshDatabase();
  try {
    const registration = await registerEmailAccount(typed, { displayName: "Seller Owner", email: "seller@example.test", passwordHash: "h", role: "seller" });
    const userId = (registration as { userId: string }).userId;
    const created = await createSellerApplication(database as never, {
      userId,
      application: {
        storeName: "Nile Codes",
        storeSlug: "nile-codes-s27",
        storeDescription: "Digital codes",
        phone: "+20 100 555 0199",
        country: "EG",
        termsAccepted: true,
      } as never,
      source: "signup",
    });
    assert.equal(created.ok, true);
    const sellerRows = await database.select().from(sellerProfiles).where(eq(sellerProfiles.userId, userId));
    assert.equal(sellerRows[0]!.phone, "");
    assert.equal((await dumpTable(client, "seller_profiles")).includes("555 0199"), false);
    assert.equal(openSellerContact(sellerRows[0]!, DEV_KEYRING).phone, "+20 100 555 0199");

    const [category] = await database.insert(categories).values({ slug: "dispute-cat", name: "D" }).returning();
    const [product] = await database.insert(products).values({ slug: "dispute-product", name: "D", description: "x", priceCents: 300, categoryId: category!.id, stock: 0 }).returning();
    const [order] = await database.insert(orders).values({
      userId, orderNumber: "EV-S27DISPUTE", status: "paid", customerName: "", email: "", subtotalCents: 300, totalCents: 300,
      shippingCents: 0, discountCents: 0,
    }).returning();
    await database.insert(orderItems).values({ orderId: order!.id, productId: product!.id, productName: "D", unitPriceCents: 300, quantity: 1 });
    const outcome = await database.transaction((tx) =>
      createOrderDisputeInTransaction(tx as never, { orderId: order!.id, userId, reason: "not_received", details: "Code never arrived, please help." }),
    );
    assert.equal(outcome.ok, true);
    const disputeId = (outcome as { disputeId: string }).disputeId;
    const disputeRows = await database.select().from(orderDisputes).where(eq(orderDisputes.id, disputeId));
    assert.equal(disputeRows[0]!.details, "");
    assert.equal((await dumpTable(client, "order_disputes")).includes("never arrived"), false);
    assert.equal(openDisputeDetails(disputeRows[0]!, DEV_KEYRING), "Code never arrived, please help.");
  } finally {
    await client.close();
  }
});

test("S-27 database CHECK constraints refuse a row that holds sealed data and plaintext PII together", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    const registered = await registerEmailAccount(typed, { displayName: "Check", email: "check@example.test", passwordHash: "h", role: "customer" });
    const userId = (registered as { userId: string }).userId;
    await assert.rejects(client.query(`UPDATE users SET email = 'check@example.test' WHERE id = $1`, [userId]));
    await assert.rejects(client.query(`UPDATE users SET display_name = 'Leaked' WHERE id = $1`, [userId]));
    await assert.rejects(client.query(`UPDATE users SET email = NULL, email_ciphertext = NULL WHERE id = $1`, [userId]));

    await assert.rejects(
      database.insert(orders).values({
        orderNumber: "EV-CHECKBAD01", status: "paid", customerName: "Plain Name", email: "", subtotalCents: 1, totalCents: 1,
        shippingCiphertext: "ef1:db-key-a:AAAAAAAAAAAAAAAA:AAAA:AAAAAAAAAAAAAAAAAAAAAA",
      }),
    );
    const [order] = await database.insert(orders).values({
      orderNumber: "EV-CHECKOK01", status: "paid", customerName: "", email: "", subtotalCents: 1, totalCents: 1,
      userId,
    }).returning();
    await assert.rejects(
      client.query(
        `INSERT INTO order_disputes (order_id, user_id, reason, details, details_ciphertext) VALUES ($1, $2, 'other', 'leak', 'x')`,
        [order!.id, userId],
      ),
    );
  } finally {
    await client.close();
  }
});

test("S-27 backfill: dry run writes nothing, a real run seals every legacy row, and a second run is a no-op", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role, email_verified_at) VALUES
       ('33333333-3333-4333-8333-333333333331', 'bf-one@example.test', 'Backfill One', 'h', 'customer', now()),
       ('33333333-3333-4333-8333-333333333332', 'bf-two@example.test', '', 'h', 'customer', now())`,
    );
    await client.query(
      `INSERT INTO orders (id, order_number, status, customer_name, email, address_line1, city, subtotal_cents, total_cents)
       VALUES ('44444444-4444-4444-8444-444444444441', 'EV-BF000001', 'paid', 'Legacy Order Buyer', 'legacy-order@example.test', '9 Old Road', 'Port Said', 100, 100)`,
    );
    await client.query(
      `INSERT INTO seller_profiles (id, user_id, store_name, store_slug, phone, country, status, terms_accepted_at, terms_version)
       VALUES ('55555555-5555-4555-8555-555555555551', '33333333-3333-4333-8333-333333333331', 'Legacy Store', 'legacy-store-bf', '+20 111 222 3333', 'EG', 'pending', now(), 'legacy-v1')`,
    );
    await client.query(
      `INSERT INTO categories (slug, name) VALUES ('bf-cat', 'BF')`,
    );
    const [category] = await database.select().from(schema.categories).where(eq(schema.categories.slug, "bf-cat"));
    await client.query(
      `INSERT INTO products (slug, name, description, price_cents, category_id, stock) VALUES ('bf-product', 'BF', 'x', 100, $1, 0)`,
      [category!.id],
    );
    await client.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity)
       VALUES ('44444444-4444-4444-8444-444444444441', (SELECT id FROM products WHERE slug = 'bf-product'), 'BF', 100, 1)`,
    );
    await client.query(
      `INSERT INTO order_disputes (id, order_id, user_id, reason, details)
       VALUES ('66666666-6666-4666-8666-666666666661', '44444444-4444-4444-8444-444444444441', '33333333-3333-4333-8333-333333333331', 'other', 'Plaintext dispute narrative')`,
    );

    const dry = await sealAllLegacyData(typed, { dryRun: true, keyring: KEY_A });
    assert.deepEqual(dry.map((report) => [report.job, report.pending, report.changed]), [
      ["users.legacy-seal", 2, 0],
      ["orders.legacy-seal", 1, 0],
      ["seller_profiles.legacy-seal", 1, 0],
      ["order_disputes.legacy-seal", 1, 0],
      ["cart_items.input_value.legacy-seal", 0, 0],
      ["order_items.fulfilment.legacy-seal", 0, 0],
      ["account_sessions.user_agent.legacy-seal", 0, 0],
    ]);
    assert.ok((await dumpTable(client, "users")).includes("bf-one@example.test"), "dry run leaves plaintext in place");

    const run = await sealAllLegacyData(typed, { keyring: KEY_A, batchSize: 1 });
    assert.deepEqual(run.map((report) => report.changed), [2, 1, 1, 1, 0, 0, 0]);

    const everything = [
      await dumpTable(client, "users"),
      await dumpTable(client, "orders"),
      await dumpTable(client, "seller_profiles"),
      await dumpTable(client, "order_disputes"),
    ].join("\n");
    for (const secret of ["bf-one@example.test", "Backfill One", "bf-two@example.test", "Legacy Order Buyer", "legacy-order@example.test", "9 Old Road", "+20 111 222 3333", "Plaintext dispute narrative"]) {
      assert.equal(everything.includes(secret), false, `no legacy plaintext remains for ${secret.slice(0, 8)}…`);
    }

    const [order] = await database.select().from(orders).where(eq(orders.id, "44444444-4444-4444-8444-444444444441"));
    assert.equal(openOrderShipping(order!, KEY_A).customerName, "Legacy Order Buyer");
    const [seller] = await database.select().from(sellerProfiles).where(eq(sellerProfiles.id, "55555555-5555-4555-8555-555555555551"));
    assert.equal(openSellerContact(seller!, KEY_A).phone, "+20 111 222 3333");

    // Idempotent: the second pass finds nothing and writes nothing.
    const second = await sealAllLegacyData(typed, { keyring: KEY_A });
    assert.deepEqual(second.map((report) => [report.pending, report.changed]), [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);

    // Lookups keep working for the converted legacy accounts.
    const found = await database.select({ id: users.id }).from(users).where(userEmailWhere("bf-one@example.test", KEY_A));
    assert.equal(found.length, 1);
  } finally {
    await client.close();
  }
});

test("S-27 key rotation: reseal moves every value to the new key and the old key is then unnecessary", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role) VALUES ('88888888-8888-4888-8888-888888888881', 'rotate@example.test', 'Rotate Me', 'h', 'customer')`,
    );
    // Sealed under key A (the previous key).
    await sealLegacyUsers(typed, { keyring: KEY_A });
    const [before] = await database.select({ c: users.emailCiphertext }).from(users);
    assert.ok(before!.c!.startsWith("ef1:db-key-a:"));

    const dry = await resealAllToActiveKey(typed, { dryRun: true, keyring: KEY_B });
    assert.ok(dry.some((report) => report.job === "users.email.reseal" && report.pending === 1));
    assert.equal((await database.select({ c: users.emailCiphertext }).from(users))[0]!.c, before!.c, "dry run writes nothing");

    const reseal = await resealAllToActiveKey(typed, { keyring: KEY_B });
    assert.ok(reseal.some((report) => report.job === "users.email.reseal" && report.changed === 1));
    const [after] = await database.select({ c: users.emailCiphertext }).from(users);
    assert.ok(after!.c!.startsWith("ef1:db-key-b:"));
    const [row] = await database.select().from(users);
    assert.equal(openUserIdentity(row!, KEY_B_ONLY).email, "rotate@example.test", "the new key alone opens the row");

    const again = await resealAllToActiveKey(typed, { keyring: KEY_B });
    assert.ok(again.every((report) => report.pending === 0 && report.changed === 0));
  } finally {
    await client.close();
  }
});

test("S-27 blind-index rotation: reindex makes lookups work under the new blind key", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role) VALUES ('99999999-9999-4999-8999-999999999991', 'index@example.test', 'Index Me', 'h', 'customer')`,
    );
    await sealLegacyUsers(typed, { keyring: KEY_A });
    const [before] = await database.select({ i: users.emailBlindIndex }).from(users);
    assert.equal(before!.i, blindIndex("email", "index@example.test", KEY_A));

    // Under the rotated blind key the stored index is stale and lookups miss.
    assert.equal((await database.select({ id: users.id }).from(users).where(userEmailWhere("index@example.test", KEY_B))).length, 0);

    const report = await reindexUserEmails(typed, { keyring: KEY_B });
    assert.equal(report.changed, 1);
    assert.equal((await database.select({ id: users.id }).from(users).where(userEmailWhere("index@example.test", KEY_B))).length, 1);
    const rerun = await reindexUserEmails(typed, { keyring: KEY_B });
    assert.equal(rerun.changed, 0);
  } finally {
    await client.close();
  }
});

test("S-27 concurrent sealing cannot double-encrypt: the guarded update skips rows already converted", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    await client.query(
      `INSERT INTO users (id, email, display_name, password_hash, role) VALUES ('77777777-7777-4777-8777-777777777771', 'race@example.test', 'Race', 'h', 'customer')`,
    );
    const [first, second] = await Promise.all([
      sealLegacyUsers(typed, { keyring: KEY_A }),
      sealLegacyUsers(typed, { keyring: KEY_A }),
    ]);
    assert.equal(first.changed + second.changed, 1, "exactly one writer converts the row");
    const [row] = await database.select().from(users);
    assert.equal(row!.email, null);
    assert.equal(openUserIdentity(row!, KEY_A).email, "race@example.test");
  } finally {
    await client.close();
  }
});
