/**
 * Storefront visibility predicate (S-26).
 *
 * A catalogue row is public only when **both** hold:
 *
 *  1. the listing is published (`products.is_active`), and
 *  2. the owner is E-Vora itself (`seller_id IS NULL`) or a seller whose
 *     profile is `approved`.
 *
 * The seller half matters because a suspended or still-pending merchant's
 * listings must disappear from the storefront even if the merchant flips their
 * own `is_active` flag: approval status is the platform's decision, not the
 * seller's. It is expressed as one `EXISTS` subquery so every read path can use
 * the exact same predicate without changing its join shape — a predicate that
 * is only applied on the product page but forgotten in the cart, the search
 * index or the omnibox would let a suspended seller keep selling.
 *
 * Deliberately free of `server-only`: the predicate is asserted directly in
 * SQL-level tests.
 */
import { sql, type SQL } from "drizzle-orm";
import { products } from "../db/schema";

export const PUBLIC_PRODUCT_VISIBILITY: SQL = sql`(
  ${products.isActive}
  AND (
    ${products.sellerId} IS NULL
    OR EXISTS (
      SELECT 1
      FROM seller_profiles AS seller_visibility
      WHERE seller_visibility.id = ${products.sellerId}
        AND seller_visibility.status = 'approved'
    )
  )
)`;
