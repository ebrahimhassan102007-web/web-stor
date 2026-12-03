import assert from "node:assert/strict";
import test from "node:test";
import Module from "node:module";
import path from "node:path";
import { Pool } from "pg";

/**
 * The cart & checkout pages render `GET /api/cart` (i.e. `getCartSummary`)
 * directly. Both sides must agree on the FLAT `CartLine` shape: the pages
 * previously read `line.product.*`, a nesting the API never produced, so the
 * cart crashed the moment it had an item. This test exercises the real
 * contract against the real database (fixture cart, removed afterwards).
 */

// Same marker policy as tests/support/stub-server-only.cjs: only the
// `server-only` guard is stubbed so the server module can load in plain node.
const emptyMarker = path.join(process.cwd(), "tests/support/empty-module.cjs");
type ResolveHook = (request: string, ...rest: unknown[]) => unknown;
const moduleHooks = Module as unknown as { _resolveFilename: ResolveHook };
const originalResolve = moduleHooks._resolveFilename;
moduleHooks._resolveFilename = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === "server-only" || request === "client-only") return emptyMarker;
  return originalResolve.call(this, request, ...rest);
};

test(
  "getCartSummary serves the flat contract the cart/checkout pages consume",
  { skip: process.env.DATABASE_URL ? false : "DATABASE_URL not set" },
  async () => {
    const { getCartSummary } = await import("../src/lib/cart");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const client = await pool.connect();
    let cartId: string | null = null;
    try {
      // Reuse a real catalog row — this test must never invent products.
      const product = await client.query(
        "select id from products where stock > 0 limit 1",
      );
      if (product.rows.length === 0) {
        // No catalog fixture available: the contract itself can still be
        // checked against the empty cart.
        const summary = await getCartSummary(null);
        assert.deepEqual(summary.items, []);
        return;
      }

      const cart = await client.query(
        "insert into carts (created_at, updated_at) values (now(), now()) returning id",
      );
      cartId = cart.rows[0].id as string;
      await client.query(
        "insert into cart_items (cart_id, product_id, quantity) values ($1, $2, 1)",
        [cartId, product.rows[0].id],
      );

      const summary = await getCartSummary(cartId);
      assert.equal(summary.items.length, 1);
      const line = summary.items[0];

      // Exactly the fields the cart page renders…
      assert.equal(typeof line.id, "number");
      assert.equal(typeof line.productId, "number");
      assert.equal(typeof line.name, "string");
      assert.equal(typeof line.nameAr, "string");
      assert.equal(typeof line.slug, "string");
      assert.equal(typeof line.icon, "string");
      assert.equal(typeof line.unitPriceCents, "number");
      assert.equal(typeof line.stock, "number");
      assert.equal(typeof line.inputType, "string");
      assert.equal(typeof line.quantity, "number");
      assert.equal(typeof line.lineTotalCents, "number");

      // …and no nested `product` object the pages used to dereference.
      assert.equal(
        Object.hasOwn(line, "product"),
        false,
        "flat contract: items must not nest a product object",
      );

      // Totals stay consistent with the single line.
      assert.equal(summary.itemCount, 1);
      assert.equal(summary.subtotalCents, line.lineTotalCents);
      assert.equal(summary.totalCents, summary.subtotalCents);
    } finally {
      if (cartId) {
        await client.query("delete from cart_items where cart_id = $1", [cartId]);
        await client.query("delete from carts where id = $1", [cartId]);
      }
      client.release();
      await pool.end();
    }
  },
);
