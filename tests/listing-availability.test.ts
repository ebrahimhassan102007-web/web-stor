import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { migrateDatabase } from "../src/lib/db/migrations";
import { addToCartLine } from "../src/lib/db/cart-operations";
import { recordDemoOrder } from "../src/lib/db/demo-order";

const run = promisify(execFile);

test("unpublished products cannot be added or checked out, including existing cart lines", async () => {
  const client = new PGlite();
  const previousMode = process.env.CHECKOUT_MODE;
  const previousOrigin = process.env.APP_ORIGIN;
  process.env.CHECKOUT_MODE = "demo";
  delete process.env.APP_ORIGIN;

  try {
    await migrateDatabase({ client: client as never });
    const db = drizzle(client, { schema });
    const [category] = await db
      .insert(schema.categories)
      .values({ slug: "listing-test", name: "Listing test" })
      .returning();
    const [product] = await db
      .insert(schema.products)
      .values({
        slug: "listing-test-product",
        name: "Listing",
        description: "Test",
        priceCents: 100,
        categoryId: category!.id,
        stock: 2,
        isActive: true,
      })
      .returning();
    const [cart] = await db.insert(schema.carts).values({}).returning();

    assert.deepEqual(
      await addToCartLine(db, { cartId: cart!.id, productId: product!.id, quantity: 1 }),
      { error: null },
    );

    await db
      .update(schema.products)
      .set({ isActive: false })
      .where(eq(schema.products.id, product!.id));

    assert.deepEqual(
      await addToCartLine(db, { cartId: cart!.id, productId: product!.id, quantity: 1 }),
      { error: "missing" },
    );

    const result = await recordDemoOrder(db, {
      cartId: cart!.id,
      idempotencyKey: "a".repeat(64),
      shipping: {
        customerName: "Buyer",
        email: "buyer@example.invalid",
        addressLine1: "",
        city: "",
        postalCode: "",
        country: "",
      },
    });
    assert.deepEqual(result, { status: "unavailable", productName: "Listing" });
    assert.equal((await db.select().from(schema.orders)).length, 0);
  } finally {
    await client.close();
    if (previousMode === undefined) delete process.env.CHECKOUT_MODE;
    else process.env.CHECKOUT_MODE = previousMode;
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
  }
});

test("suspended seller products cannot be added or checked out even if isActive stays true", async () => {
  const client = new PGlite();
  const previousMode = process.env.CHECKOUT_MODE;
  const previousOrigin = process.env.APP_ORIGIN;
  process.env.CHECKOUT_MODE = "demo";
  delete process.env.APP_ORIGIN;

  try {
    await migrateDatabase({ client: client as never });
    const db = drizzle(client, { schema });
    const [category] = await db
      .insert(schema.categories)
      .values({ slug: "seller-visibility-test", name: "Seller Visibility" })
      .returning();
    const [user] = await db
      .insert(schema.users)
      .values({ email: "seller-suspend@example.invalid", displayName: "Seller" })
      .returning();
    const [seller] = await db
      .insert(schema.sellerProfiles)
      .values({
        userId: user!.id,
        storeName: "Seller Store",
        storeSlug: "seller-suspend-store",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "approved",
        termsAcceptedAt: new Date(),
      })
      .returning();
    const [product] = await db
      .insert(schema.products)
      .values({
        slug: "seller-suspend-product",
        name: "Seller Product",
        description: "Test",
        priceCents: 250,
        categoryId: category!.id,
        sellerId: seller!.id,
        stock: 3,
        isActive: true,
      })
      .returning();
    const [cart] = await db.insert(schema.carts).values({}).returning();

    assert.deepEqual(
      await addToCartLine(db, { cartId: cart!.id, productId: product!.id, quantity: 1 }),
      { error: null },
    );

    await db
      .update(schema.sellerProfiles)
      .set({ status: "suspended" })
      .where(eq(schema.sellerProfiles.id, seller!.id));

    assert.deepEqual(
      await addToCartLine(db, { cartId: cart!.id, productId: product!.id, quantity: 1 }),
      { error: "missing" },
    );

    const result = await recordDemoOrder(db, {
      cartId: cart!.id,
      idempotencyKey: "b".repeat(64),
      shipping: {
        customerName: "Buyer",
        email: "buyer@example.invalid",
        addressLine1: "",
        city: "",
        postalCode: "",
        country: "",
      },
    });
    assert.deepEqual(result, { status: "unavailable", productName: "Seller Product" });
    assert.equal((await db.select().from(schema.orders)).length, 0);
  } finally {
    await client.close();
    if (previousMode === undefined) delete process.env.CHECKOUT_MODE;
    else process.env.CHECKOUT_MODE = previousMode;
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
  }
});

test("catalog queries never resurrect unpublished or suspended showcase slugs and cart reports stock=0", async () => {
  const probe = path.join(process.cwd(), "tests/support/catalog-availability-probe.ts");
  const stub = path.join(process.cwd(), "tests/support/stub-server-only.cjs");

  const { stdout } = await run(process.execPath, ["--import", "tsx", probe], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      NODE_OPTIONS: `--require ${stub}`,
    } as NodeJS.ProcessEnv,
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  });

  const line = stdout.trim().split(/\r?\n/).at(-1);
  assert.ok(line, "probe must emit JSON summary");
  const result = JSON.parse(line) as {
    bySlugUnpublished: boolean;
    bySlugSuspended: boolean;
    bySlugApprovedSlug: string | null;
    featuredSlugs: string[];
    filteredSlugs: string[];
    omniboxSlugs: string[];
    publicSlugs: string[];
    aiToolsCount: number;
    relatedSlugs: string[];
    cartStocks: Record<string, number>;
  };

  assert.equal(result.bySlugUnpublished, false, "unpublished real slug must not be resurrected");
  assert.equal(result.bySlugSuspended, false, "suspended seller slug must not be resurrected");
  assert.equal(result.bySlugApprovedSlug, "approved-live-item");

  for (const list of [
    result.featuredSlugs,
    result.filteredSlugs,
    result.omniboxSlugs,
    result.publicSlugs,
    result.relatedSlugs,
  ]) {
    assert.equal(list.includes("chatgpt-pro-1mo"), false, "unpublished slug leaked into catalog");
    assert.equal(list.includes("gemini-pro-1mo"), false, "suspended seller slug leaked into catalog");
  }

  assert.deepEqual(result.publicSlugs, ["approved-live-item"]);
  assert.equal(result.aiToolsCount, 1, "only the approved active listing counts toward category count");
  assert.equal(result.cartStocks["chatgpt-pro-1mo"], 0);
  assert.equal(result.cartStocks["gemini-pro-1mo"], 0);
  assert.equal(result.cartStocks["approved-live-item"], 4);
});
