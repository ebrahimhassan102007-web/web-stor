import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { fulfillmentVault, orderItems, orders } from "@/lib/db/schema";
import { parseOrderReference } from "@/lib/validation";

const eligibleStatuses = ["paid", "fulfilled", "completed"] as const;

/**
 * Every column a decryptor may need. `v1` rows use `keyId`/`ciphertext`/`iv`/
 * `authTag`; `v2` rows add the wrapped DEK and the KEK id. The record context
 * (`productId` + `orderItemId`) is part of the v2 GCM AAD, so it must travel
 * with the ciphertext.
 */
type CiphertextRow = {
  productId: number;
  orderItemId: number | null;
  envelopeVersion: string;
  keyId: string;
  ciphertext: string | null;
  iv: string | null;
  authTag: string | null;
  wrappedDek: string | null;
  dekIv: string | null;
  dekAuthTag: string | null;
  kekId: string | null;
};

/**
 * Owner-scoped, one-time decryption primitive. The caller must wrap this in a
 * transaction; decryption is injected so this domain operation is testable
 * without importing the server-only database singleton.
 *
 * `orderReference` is the id **or** the buyer-visible order number, because
 * both are used by the order centre and the checkout success page. Ownership
 * (`orders.user_id = userId`) is always part of the predicate, so neither form
 * can be used to read another buyer's delivery. An unparseable reference is a
 * miss, never a query.
 */
export async function revealOrderCodesInTransaction<TQueryResult extends PgQueryResultHKT>(
  tx: PgDatabase<TQueryResult, typeof schema>,
  orderReference: string,
  userId: string,
  decrypt: (row: CiphertextRow) => string,
): Promise<string[]> {
  const reference = parseOrderReference(orderReference);
  if (!reference) return [];
  const ownerPredicate =
    reference.kind === "id"
      ? eq(orders.id, reference.value)
      : eq(orders.orderNumber, reference.value);
  const [order] = await tx.select({ id: orders.id, status: orders.status }).from(orders)
    .where(and(ownerPredicate, eq(orders.userId, userId))).for("update").limit(1);
  if (!order || !(eligibleStatuses as readonly string[]).includes(order.status)) return [];
  const itemRows = await tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, order.id));
  if (!itemRows.length) return [];
  const rows = await tx.select().from(fulfillmentVault)
    .where(inArray(fulfillmentVault.orderItemId, itemRows.map((item) => item.id)))
    .orderBy(asc(fulfillmentVault.orderItemId), asc(fulfillmentVault.codeIndex))
    .for("update");
  if (!rows.length || rows.some((row) => row.revealedAt !== null)) throw new Error("FULFILLMENT_ALREADY_REVEALED");
  const codes = rows.map((row) => decrypt(row));
  const updated = await tx.update(fulfillmentVault)
    .set({ revealedAt: new Date(), revealCount: 1 })
    .where(and(inArray(fulfillmentVault.id, rows.map((row) => row.id)), isNull(fulfillmentVault.revealedAt)))
    .returning({ id: fulfillmentVault.id });
  if (updated.length !== rows.length) throw new Error("FULFILLMENT_REVEAL_CONFLICT");
  return codes;
}
