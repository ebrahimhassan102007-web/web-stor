/**
 * S-27 migration 0013 on PGlite (disposable, in-process PostgreSQL).
 *
 * Covers the fulfilment path that stores delivery input and order-item copies
 * and the session user-agent: sealed on write, opened only for the owner,
 * bound to the row (AAD) so a value cannot be moved between rows, rejected
 * when tampered with, exclusive with the plaintext column, and converted by
 * the backfill job. Nothing here touches a shared or production database.
 */
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import { accountSessions, cartItems, carts, categories, orderItems, orders, products, users } from "../src/lib/db/schema";
import { addToCartLine } from "../src/lib/db/cart-operations";
import { recordDemoOrder } from "../src/lib/db/demo-order";
import { fieldContext, openField, resolveFieldKeyring } from "../src/lib/security/field-crypto";
import {
  openCartInput,
  openOrderItemFulfilment,
  openSessionUserAgent,
  sealCartInput,
  sealOrderItemFulfilment,
  sealSessionUserAgent,
  lineRowId,
} from "../src/lib/security/record-pii";
import { sealLegacyCartInputs, sealLegacySessions, RESEAL_TARGETS, resealAllToActiveKey, type FieldDatabase } from "../src/lib/security/field-backfill";

const KEY = resolveFieldKeyring({
  NODE_ENV: "test",
  FIELD_ENCRYPTION_KEY: "e5".repeat(32),
  FIELD_ENCRYPTION_KEY_ID: "fulfil-key-a",
  FIELD_BLIND_INDEX_KEY: "f6".repeat(32),
  FIELD_BLIND_INDEX_KEY_ID: "fulfil-blind-a",
});
const KEY_NEXT = resolveFieldKeyring({
  NODE_ENV: "test",
  FIELD_ENCRYPTION_KEY: "a7".repeat(32),
  FIELD_ENCRYPTION_KEY_ID: "fulfil-key-b",
  FIELD_ENCRYPTION_PREVIOUS_KEYS: `fulfil-key-a:${"e5".repeat(32)}`,
  FIELD_BLIND_INDEX_KEY: "f6".repeat(32),
  FIELD_BLIND_INDEX_KEY_ID: "fulfil-blind-a",
});

async function freshDatabase() {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const database = drizzle(client, { schema });
  return { client, database, typed: database as unknown as FieldDatabase };
}

async function seedCatalogue(database: ReturnType<typeof drizzle<typeof schema>>) {
  const [category] = await database.insert(categories).values({ slug: "fulfil-cat", name: "Fulfil" }).returning();
  const [product] = await database.insert(products).values({
    slug: "fulfil-product", name: "Fulfil code", description: "x", priceCents: 500,
    categoryId: category!.id, stock: 10, inputType: "player-id",
  }).returning();
  return product!;
}

async function dumpTable(client: PGlite, table: string): Promise<string> {
  const rows = await client.query<Record<string, unknown>>(`SELECT * FROM "${table}"`);
  return JSON.stringify(rows.rows);
}

const PLAYER_ID = "7654321098";

test("S-27 0013 adds sealed fulfilment and session columns with exclusivity CHECKs", async () => {
  const { client } = await freshDatabase();
  try {
    const checks = await client.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conname IN (
         'cart_items_input_sealed_exclusive','order_items_fulfilment_sealed_exclusive','account_sessions_user_agent_sealed_exclusive')`,
    );
    assert.equal(checks.rows.length, 3);
  } finally {
    await client.close();
  }
});

test("cart line delivery input is stored sealed and opened only for the owner", async () => {
  const { client, database } = await freshDatabase();
  try {
    const product = await seedCatalogue(database);
    const [cart] = await database.insert(carts).values({}).returning();
    const result = await addToCartLine(database, { cartId: cart!.id, productId: product.id, quantity: 1, inputValue: PLAYER_ID });
    assert.ok(result, "cart add must succeed");

    const stored = await dumpTable(client, "cart_items");
    assert.equal(stored.includes(PLAYER_ID), false, "cart storage must not contain the player id");
    const [line] = await database.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    assert.ok(line);
    assert.equal(line.inputValue, null);
    assert.ok(line.inputValueCiphertext?.startsWith("ef1:"));
    assert.equal(openCartInput({ ...line, cartId: cart!.id }), PLAYER_ID);
  } finally {
    await client.close();
  }
});

test("cart input cannot be opened under another line's identity (AAD binding)", async () => {
  const sealed = sealCartInput("11111111-1111-4111-8111-111111111111", 7, PLAYER_ID, KEY).inputValueCiphertext!;
  assert.throws(() =>
    openCartInput({ cartId: "22222222-2222-4222-8222-222222222222", productId: 7, inputValue: null, inputValueCiphertext: sealed }, KEY),
  );
  assert.throws(() =>
    openCartInput({ cartId: "11111111-1111-4111-8111-111111111111", productId: 8, inputValue: null, inputValueCiphertext: sealed }, KEY),
  );
});

test("checkout seals order-item fulfilment copies and the owner can read them back", async () => {
  const { client, database } = await freshDatabase();
  const previousMode = process.env.CHECKOUT_MODE;
  process.env.CHECKOUT_MODE = "demo";
  try {
    const product = await seedCatalogue(database);
    const [cart] = await database.insert(carts).values({}).returning();
    await addToCartLine(database, { cartId: cart!.id, productId: product.id, quantity: 1, inputValue: PLAYER_ID });
    const result = await recordDemoOrder(database, {
      cartId: cart!.id,
      idempotencyKey: "f".repeat(64),
      shipping: { customerName: "Nour", email: "nour@example.test", addressLine1: "1 Quay", addressLine2: "", city: "Port Said", postalCode: "42511", country: "EG" },
    });
    assert.equal(result.status, "recorded");
    const [order] = await database.select().from(orders).where(eq(orders.orderNumber, (result as { orderNumber: string }).orderNumber));
    const [item] = await database.select().from(orderItems).where(eq(orderItems.orderId, order!.id));
    assert.ok(item);

    const stored = await dumpTable(client, "order_items");
    assert.equal(stored.includes(PLAYER_ID), false, "order items must not store the player id in clear");
    assert.equal(item.deliveryInfo, null);
    assert.equal(item.fulfillmentTarget, null);
    assert.ok(item.deliveryInfoCiphertext?.startsWith("ef1:"));
    assert.ok(item.fulfillmentTargetCiphertext?.startsWith("ef1:"));

    const opened = openOrderItemFulfilment({ ...item, orderId: order!.id });
    assert.equal(opened.fulfillmentTarget?.value, PLAYER_ID);
    assert.equal(opened.deliveryInfo, `player-id:${PLAYER_ID}`);
  } finally {
    await client.close();
    if (previousMode === undefined) delete process.env.CHECKOUT_MODE;
    else process.env.CHECKOUT_MODE = previousMode;
  }
});

test("tampered fulfilment ciphertext is rejected, and the CHECK refuses dual plaintext and sealed copies", async () => {
  const { client, database } = await freshDatabase();
  try {
    const product = await seedCatalogue(database);
    const [order] = await database.insert(orders).values({
      orderNumber: "FUL-1", customerName: "", email: "", addressLine1: "", addressLine2: "", city: "", postalCode: "", country: "",
      subtotalCents: 500, totalCents: 500, status: "paid",
    } as typeof orders.$inferInsert).returning();
    const sealed = sealOrderItemFulfilment(order!.id, product.id, {
      deliveryInfo: null,
      fulfillmentTarget: { type: "player-id", value: PLAYER_ID },
    }, KEY);
    const tamperedCiphertext = sealed.fulfillmentTargetCiphertext!.slice(0, -2) + (sealed.fulfillmentTargetCiphertext!.endsWith("AA") ? "BB" : "AA");
    assert.throws(() => openOrderItemFulfilment({
      orderId: order!.id, productId: product.id,
      deliveryInfo: null, deliveryInfoCiphertext: null,
      fulfillmentTarget: null, fulfillmentTargetCiphertext: tamperedCiphertext,
    }, KEY));

    // Exclusivity: a row carrying both the plaintext and the sealed copy of the same field is refused.
    await assert.rejects(
      client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity, delivery_info, delivery_info_ciphertext)
         VALUES ($1, $2, 'x', 1, 1, 'plain', 'ef1:k:i:c:t')`,
        [order!.id, product.id],
      ),
      /order_items_fulfilment_sealed_exclusive/,
    );
  } finally {
    await client.close();
  }
});

test("legacy plaintext cart input and session user agent are sealed by the backfill and read correctly", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    const product = await seedCatalogue(database);
    const [cart] = await database.insert(carts).values({}).returning();
    await database.insert(cartItems).values({ cartId: cart!.id, productId: product.id, quantity: 1, inputValue: PLAYER_ID });
    const [user] = await database.insert(users).values({ id: "44444444-4444-4444-8444-444444444444", email: "legacy@example.test", displayName: "Legacy", passwordHash: "scrypt$x", role: "customer" } as typeof users.$inferInsert).returning();
    const sessionId = "55555555-5555-4555-8555-555555555555";
    await database.insert(accountSessions).values({ id: sessionId, userId: user!.id, tokenHash: "h".repeat(64), expiresAt: new Date("2031-01-01T00:00:00Z"), userAgent: "Legacy-Agent/1.0" });

    const dry = await sealLegacyCartInputs(typed, { keyring: KEY, dryRun: true });
    assert.equal(dry.pending, 1);
    assert.equal(dry.changed, 0);

    await sealLegacyCartInputs(typed, { keyring: KEY });
    await sealLegacySessions(typed, { keyring: KEY });
    const [line] = await database.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    assert.equal(line!.inputValue, null);
    assert.equal(openCartInput({ ...line!, cartId: cart!.id }, KEY), PLAYER_ID);

    const stored = await dumpTable(client, "account_sessions");
    assert.equal(stored.includes("Legacy-Agent"), false);
    const [session] = await database.select().from(accountSessions).where(eq(accountSessions.id, sessionId));
    assert.equal(openSessionUserAgent({ id: sessionId, userAgent: session!.userAgent, userAgentCiphertext: session!.userAgentCiphertext }, KEY), "Legacy-Agent/1.0");

    // Idempotent: a second run finds nothing pending.
    const again = await sealLegacyCartInputs(typed, { keyring: KEY });
    assert.equal(again.pending, 0);
    assert.equal(again.changed, 0);
  } finally {
    await client.close();
  }
});

test("sealed values survive key rotation through the reseal job, including composite line keys", async () => {
  const { client, database, typed } = await freshDatabase();
  try {
    const product = await seedCatalogue(database);
    const [cart] = await database.insert(carts).values({}).returning();
    // Seal explicitly under KEY, so the rotation starts from a known key.
    await database.insert(cartItems).values({
      cartId: cart!.id, productId: product.id, quantity: 1, ...sealCartInput(cart!.id, product.id, PLAYER_ID, KEY),
    });
    const [before] = await database.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    const oldCiphertext = before!.inputValueCiphertext;

    assert.ok(RESEAL_TARGETS.some((target) => target.job === "cart_items.input_value.reseal"), "reseal target for cart input must be registered");
    await resealAllToActiveKey(typed, { keyring: KEY_NEXT, dryRun: false, batchSize: 50 });

    const [after] = await database.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    assert.notEqual(after!.inputValueCiphertext, oldCiphertext, "ciphertext must be re-sealed under the new key");
    assert.equal(openCartInput({ ...after!, cartId: cart!.id }, KEY_NEXT), PLAYER_ID);
    assert.throws(() => openCartInput({ ...after!, cartId: cart!.id }, KEY));
  } finally {
    await client.close();
  }
});

test("line row id is the parent id and product id joined by a dash (valid AAD charset)", () => {
  const id = lineRowId("66666666-6666-4666-8666-666666666666", 42);
  assert.equal(id, "66666666-6666-4666-8666-666666666666-42");
  assert.match(id, /^[A-Za-z0-9-]{1,64}$/);
});

test("session user agent is sealed and bound to the session id", () => {
  const sealed = sealSessionUserAgent("77777777-7777-4777-8777-777777777777", "Mozilla/5.0 test", KEY).userAgentCiphertext!;
  assert.equal(openSessionUserAgent({ id: "77777777-7777-4777-8777-777777777777", userAgent: "", userAgentCiphertext: sealed }, KEY), "Mozilla/5.0 test");
  assert.throws(() => openSessionUserAgent({ id: "88888888-8888-4888-8888-888888888888", userAgent: "", userAgentCiphertext: sealed }, KEY));
  assert.equal(openField(sealed, fieldContext("account_sessions", "user_agent", "77777777-7777-4777-8777-777777777777"), KEY), "Mozilla/5.0 test");
});
