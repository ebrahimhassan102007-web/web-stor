import type { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, products } from "@/lib/db";
import { addToCartLine } from "@/lib/db/cart-operations";
import { getOrCreateCartId } from "@/lib/security/session";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { readJsonBody, JSON_BODY_STATUS } from "@/lib/security/read-json";
import { addToCartSchema } from "@/lib/validation";
import { getCartSummary } from "@/lib/cart";
import { jsonOk, jsonError, handleUnexpected } from "@/lib/http";
import { PUBLIC_PRODUCT_VISIBILITY } from "@/lib/marketplace/product-visibility";

export const dynamic = "force-dynamic";

/** POST /api/cart/items — add a product to the cart atomically. */
export async function POST(req: NextRequest) {
  try {
    const guard = await guardMutatingRequest(req);
    if (guard) return guard;
    if (!(await enforceRateLimit("cart", [clientKey(req)], 60, 60_000))) {
      return jsonError("Too many requests. Please slow down.", 429);
    }

    const body = await readJsonBody(req, 8 * 1024);
    if (!body.ok) {
      await noteRejectedBody(req, body);
      return jsonError("Invalid request body.", JSON_BODY_STATUS[body.reason]);
    }
    const raw: unknown = body.value;

    const parsed = addToCartSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError("Invalid input.", 400, parsed.error.flatten().fieldErrors);
    }
    const { productId, quantity, inputValue } = parsed.data;

    // Preserve the existing not-found response without creating an empty cart.
    // The operation below re-reads and locks this row as the authoritative check.
    const [candidate] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, productId), PUBLIC_PRODUCT_VISIBILITY))
      .limit(1);
    // An unpublished listing (or one whose seller is not approved) answers
    // exactly like a missing product: it is not part of the storefront.
    if (!candidate) return jsonError("PRODUCT_NOT_FOUND", 404);

    const cartId = await getOrCreateCartId();
    if (!(await enforceRateLimit("cart", [`cart:${cartId}`], 60, 60_000))) {
      return jsonError("Too many requests. Please slow down.", 429);
    }
    const result = await addToCartLine(db, {
      cartId,
      productId,
      quantity,
      inputValue,
    });
    if (result.error === "missing") return jsonError("PRODUCT_NOT_FOUND", 404);
    if (result.error === "out-of-stock") return jsonError("OUT_OF_STOCK", 409);
    if (result.error === "invalid-target") return jsonError("INVALID_FULFILLMENT_TARGET", 400);

    return jsonOk(await getCartSummary(cartId), { status: 201 });
  } catch (error) {
    return handleUnexpected("cart:add", error);
  }
}
