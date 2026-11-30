import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { migrateDatabase } from "../src/lib/db/migrations";
import { addToCartLine } from "../src/lib/db/cart-operations";
import { recordDemoOrder } from "../src/lib/db/demo-order";

test("unpublished products cannot be added or checked out, including existing cart lines", async () => {
  const client = new PGlite();
  const previousMode = process.env.CHECKOUT_MODE;
  const previousOrigin = process.env.APP_ORIGIN;
  process.env.CHECKOUT_MODE = "demo";
  delete process.env.APP_ORIGIN;
  try {
    await migrateDatabase({ client: client as never });
    const db = drizzle(client, { schema });
    const [category] = await db.insert(schema.categories).values({ slug: "listing-test", name: "Listing test" }).returning();
    const [product] = await db.insert(schema.products).values({
      slug: "listing-test-product", name: "Listing", description: "Test", priceCents: 100,
      categoryId: category.id, stock: 2, isActive: true,
    }).returning();
    const [cart] = await db.insert(schema.carts).values({}).returning();
    assert.deepEqual(await addToCartLine(db, { cartId: cart.id, productId: product.id, quantity: 1 }), { error: null });
    await db.update(schema.products).set({ isActive: false }).where(eq(schema.products.id, product.id));
    assert.deepEqual(await addToCartLine(db, { cartId: cart.id, productId: product.id, quantity: 1 }), { error: "missing" });
    const result = await recordDemoOrder(db, {
      cartId: cart.id, idempotencyKey: "a".repeat(64),
      shipping: { customerName: "Buyer", email: "buyer@example.invalid", addressLine1: "", city: "", postalCode: "", country: "" },
    });
    assert.equal(result.status, "insufficient-stock");
    assert.equal((await db.select().from(schema.orders)).length, 0);
  } finally {
    await client.close();
    if (previousMode === undefined) delete process.env.CHECKOUT_MODE; else process.env.CHECKOUT_MODE = previousMode;
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = previousOrigin;
  }
});
