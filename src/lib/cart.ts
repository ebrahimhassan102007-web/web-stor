import "server-only";
import { db, cartItems, products } from "@/lib/db";
import { eq, asc, sql } from "drizzle-orm";
import { PUBLIC_PRODUCT_VISIBILITY } from "@/lib/marketplace/product-visibility";
import { openCartInput } from "@/lib/security/record-pii";

export type CartLine = {
  id: number;
  productId: number;
  name: string;
  nameAr: string;
  slug: string;
  icon: string;
  unitPriceCents: number;
  quantity: number;
  stock: number;
  lineTotalCents: number;
  /** "none" | "player-id" | "region" (see products.input_type). */
  inputType: string;
  /** Customer-supplied delivery input (Player ID / region code). */
  inputValue: string | null;
};

export type CartSummary = {
  items: CartLine[];
  itemCount: number;
  subtotalCents: number;
  /** Digital goods: delivery is instant & free; total == subtotal. */
  totalCents: number;
};

export const EMPTY_CART: CartSummary = {
  items: [],
  itemCount: 0,
  subtotalCents: 0,
  totalCents: 0,
};

/** Loads a cart with product data and computed totals (server prices only). */
export async function getCartSummary(
  cartId: string | null,
): Promise<CartSummary> {
  if (!cartId) return EMPTY_CART;

  const rows = await db
    .select({
      id: cartItems.id,
      productId: cartItems.productId,
      quantity: cartItems.quantity,
      inputValue: cartItems.inputValue,
      inputValueCiphertext: cartItems.inputValueCiphertext,
      name: products.name,
      nameAr: products.nameAr,
      slug: products.slug,
      icon: products.icon,
      unitPriceCents: products.priceCents,
      stock: products.stock,
      // A listing that is unpublished, or whose seller is not approved, is not
      // purchasable. It is reported as zero stock instead of being silently
      // dropped, so the buyer sees the line and the server can refuse it.
      publiclyListable: sql<boolean>`${PUBLIC_PRODUCT_VISIBILITY}`,
      inputType: products.inputType,
    })
    .from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.createdAt));

  const items: CartLine[] = rows.map(({ publiclyListable, inputValueCiphertext, inputValue, ...r }) => ({
    ...r,
    // Opened only for this cart's owner, who is the only caller of this path.
    inputValue: openCartInput({ cartId, productId: r.productId, inputValue, inputValueCiphertext }),
    stock: publiclyListable ? r.stock : 0,
    lineTotalCents: r.unitPriceCents * r.quantity,
  }));

  const subtotalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);

  return {
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    subtotalCents,
    totalCents: subtotalCents,
  };
}
