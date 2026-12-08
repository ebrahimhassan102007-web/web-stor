/**
 * Data conversion jobs for S-27 (backfill, re-seal after key rotation, reindex).
 *
 * Every job is:
 *  - **batched**, so a large table never holds a long lock;
 *  - **idempotent**: each row update is guarded by a `WHERE` on the value it
 *    read, so re-running converges and never double-encrypts or overwrites a
 *    concurrent change;
 *  - **dry-runnable**: `dryRun` only counts and never writes;
 *  - **non-destructive**: a legacy plaintext column is emptied only in the same
 *    statement that writes its sealed replacement.
 *
 * These functions only run through `scripts/encrypt-existing-data.ts`, against
 * a database the operator has chosen. Nothing calls them at application boot.
 */
import { and, asc, eq, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { accountSessions, cartItems, orderDisputes, orderItems, orders, sellerProfiles, users } from "@/lib/db/schema";
import {
  blindIndex,
  currentFieldKeyring,
  fieldContext,
  isSealedField,
  openField,
  sealField,
  type FieldKeyring,
} from "@/lib/security/field-crypto";
import { openDisplayName, sealUserIdentity } from "@/lib/security/user-pii";
import {
  sealCartInput,
  sealDisputeDetails,
  sealOrderItemFulfilment,
  sealOrderShipping,
  sealSellerContact,
  sealSessionUserAgent,
  type FulfillmentTarget,
} from "@/lib/security/record-pii";

export type FieldDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

export type JobOptions = {
  batchSize?: number;
  dryRun?: boolean;
  keyring?: FieldKeyring;
};

export type JobReport = {
  job: string;
  /** Rows that needed work (dry run: rows that would change). */
  pending: number;
  /** Rows actually written (always 0 in a dry run). */
  changed: number;
};

const DEFAULT_BATCH = 200;

/** Driver-neutral access to the rows of a raw statement result. */
function rowsOf<T>(result: unknown): T[] {
  return (result as { rows: T[] }).rows;
}

function batchOf(options: JobOptions): number {
  const size = options.batchSize ?? DEFAULT_BATCH;
  if (!Number.isInteger(size) || size < 1 || size > 5000) throw new Error("batchSize must be an integer from 1 to 5000");
  return size;
}

async function countRows(database: FieldDatabase, table: PgTable, where: SQL | undefined): Promise<number> {
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(table)
    .where(where);
  return row?.count ?? 0;
}

/**
 * Seal every legacy `users` row: plaintext `email` and `display_name` move into
 * the sealed columns, and the blind index is set in the same update.
 */
export async function sealLegacyUsers(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(isNotNull(users.email), isNull(users.emailCiphertext));
  const pending = await countRows(database, users, legacyWhere);
  if (options.dryRun) return { job: "users.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        displayNameCiphertext: users.displayNameCiphertext,
      })
      .from(users)
      .where(legacyWhere)
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      if (!row.email) continue;
      const updated = await database
        .update(users)
        .set(
          sealUserIdentity(
            row.id,
            { email: row.email, displayName: openDisplayName(row, keyring) },
            keyring,
          ),
        )
        .where(and(eq(users.id, row.id), eq(users.email, row.email), isNull(users.emailCiphertext)))
        .returning({ id: users.id });
      progressed += updated.length;
    }
    changed += progressed;
    // No progress means a concurrent writer changed the rows. Stop instead of
    // spinning; a re-run picks up whatever is left.
    if (progressed === 0) break;
  }
  return { job: "users.legacy-seal", pending, changed };
}

/** Seal every legacy order shipping bundle, moving the plaintext columns into it. */
export async function sealLegacyOrders(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = isNull(orders.shippingCiphertext);
  const pending = await countRows(database, orders, legacyWhere);
  if (options.dryRun) return { job: "orders.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({
        id: orders.id,
        customerName: orders.customerName,
        email: orders.email,
        addressLine1: orders.addressLine1,
        addressLine2: orders.addressLine2,
        city: orders.city,
        postalCode: orders.postalCode,
        country: orders.country,
      })
      .from(orders)
      .where(legacyWhere)
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      const updated = await database
        .update(orders)
        .set(
          sealOrderShipping(
            row.id,
            {
              customerName: row.customerName,
              email: row.email,
              addressLine1: row.addressLine1,
              addressLine2: row.addressLine2,
              city: row.city,
              postalCode: row.postalCode,
              country: row.country,
            },
            keyring,
          ),
        )
        .where(and(eq(orders.id, row.id), isNull(orders.shippingCiphertext)))
        .returning({ id: orders.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "orders.legacy-seal", pending, changed };
}

/** Seal legacy seller contact fields (phone and business registration). */
export async function sealLegacySellers(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(
    isNull(sellerProfiles.contactCiphertext),
    sql`(${sellerProfiles.phone} <> '' OR ${sellerProfiles.businessRegistration} <> '')`,
  );
  const pending = await countRows(database, sellerProfiles, legacyWhere);
  if (options.dryRun) return { job: "seller_profiles.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({
        id: sellerProfiles.id,
        phone: sellerProfiles.phone,
        businessRegistration: sellerProfiles.businessRegistration,
      })
      .from(sellerProfiles)
      .where(legacyWhere)
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      const updated = await database
        .update(sellerProfiles)
        .set(
          sealSellerContact(
            row.id,
            { phone: row.phone, businessRegistration: row.businessRegistration },
            keyring,
          ),
        )
        .where(and(eq(sellerProfiles.id, row.id), isNull(sellerProfiles.contactCiphertext)))
        .returning({ id: sellerProfiles.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "seller_profiles.legacy-seal", pending, changed };
}

/** Seal legacy dispute narratives. */
export async function sealLegacyDisputes(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(isNull(orderDisputes.detailsCiphertext), ne(orderDisputes.details, ""));
  const pending = await countRows(database, orderDisputes, legacyWhere);
  if (options.dryRun) return { job: "order_disputes.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({ id: orderDisputes.id, details: orderDisputes.details })
      .from(orderDisputes)
      .where(legacyWhere)
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      const updated = await database
        .update(orderDisputes)
        .set(sealDisputeDetails(row.id, row.details, keyring))
        .where(and(eq(orderDisputes.id, row.id), eq(orderDisputes.details, row.details), isNull(orderDisputes.detailsCiphertext)))
        .returning({ id: orderDisputes.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "order_disputes.legacy-seal", pending, changed };
}

/** Seal legacy cart delivery input. Cart lines are upserted, so the AAD key is `cartId-productId`. */
export async function sealLegacyCartInputs(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(isNotNull(cartItems.inputValue), isNull(cartItems.inputValueCiphertext));
  const pending = await countRows(database, cartItems, legacyWhere);
  if (options.dryRun) return { job: "cart_items.input_value.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({ cartId: cartItems.cartId, productId: cartItems.productId, inputValue: cartItems.inputValue })
      .from(cartItems)
      .where(legacyWhere)
      .orderBy(asc(cartItems.cartId), asc(cartItems.productId))
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      if (!row.inputValue) continue;
      const updated = await database
        .update(cartItems)
        .set(sealCartInput(row.cartId, row.productId, row.inputValue, keyring))
        .where(
          and(
            eq(cartItems.cartId, row.cartId),
            eq(cartItems.productId, row.productId),
            eq(cartItems.inputValue, row.inputValue),
            isNull(cartItems.inputValueCiphertext),
          ),
        )
        .returning({ id: cartItems.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "cart_items.input_value.legacy-seal", pending, changed };
}

/**
 * Seal legacy order-item fulfilment copies (`delivery_info` and
 * `fulfillment_target`). The plaintext is emptied in the same statement that
 * writes the sealed copies, so the exclusivity CHECK holds throughout.
 */
export async function sealLegacyOrderItems(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(
    sql`(${orderItems.deliveryInfo} IS NOT NULL OR ${orderItems.fulfillmentTarget} IS NOT NULL)`,
    isNull(orderItems.deliveryInfoCiphertext),
    isNull(orderItems.fulfillmentTargetCiphertext),
  );
  const pending = await countRows(database, orderItems, legacyWhere);
  if (options.dryRun) return { job: "order_items.fulfilment.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        deliveryInfo: orderItems.deliveryInfo,
        fulfillmentTarget: orderItems.fulfillmentTarget,
      })
      .from(orderItems)
      .where(legacyWhere)
      .orderBy(asc(orderItems.id))
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      const updated = await database
        .update(orderItems)
        .set(
          sealOrderItemFulfilment(
            row.orderId,
            row.productId,
            {
              deliveryInfo: row.deliveryInfo,
              fulfillmentTarget: row.fulfillmentTarget as FulfillmentTarget | null,
            },
            keyring,
          ),
        )
        .where(
          and(
            eq(orderItems.id, row.id),
            isNull(orderItems.deliveryInfoCiphertext),
            isNull(orderItems.fulfillmentTargetCiphertext),
          ),
        )
        .returning({ id: orderItems.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "order_items.fulfilment.legacy-seal", pending, changed };
}

/** Seal legacy account-session user agents (display-only, but still device data). */
export async function sealLegacySessions(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const legacyWhere = and(ne(accountSessions.userAgent, ""), isNull(accountSessions.userAgentCiphertext));
  const pending = await countRows(database, accountSessions, legacyWhere);
  if (options.dryRun) return { job: "account_sessions.user_agent.legacy-seal", pending, changed: 0 };

  let changed = 0;
  for (;;) {
    const rows = await database
      .select({ id: accountSessions.id, userAgent: accountSessions.userAgent })
      .from(accountSessions)
      .where(legacyWhere)
      .limit(batchSize);
    if (rows.length === 0) break;

    let progressed = 0;
    for (const row of rows) {
      const updated = await database
        .update(accountSessions)
        .set(sealSessionUserAgent(row.id, row.userAgent, keyring))
        .where(
          and(
            eq(accountSessions.id, row.id),
            eq(accountSessions.userAgent, row.userAgent),
            isNull(accountSessions.userAgentCiphertext),
          ),
        )
        .returning({ id: accountSessions.id });
      progressed += updated.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: "account_sessions.user_agent.legacy-seal", pending, changed };
}

/**
 * How a sealed column identifies its row for the AAD. `id` is a UUID primary
 * key. `cart_line` and `order_line` are `parentUuid-productId`, matching
 * `lineRowId` in record-pii.ts.
 */
type RowKind = "id" | "cart_line" | "order_line";

type ResealTarget = {
  job: string;
  table: "users" | "orders" | "seller_profiles" | "order_disputes" | "cart_items" | "order_items" | "account_sessions";
  column: string;
  rowKind: RowKind;
  context: { table: string; column: string };
};

/** Every sealed column, with the context label bound into its GCM tag. */
export const RESEAL_TARGETS: readonly ResealTarget[] = [
  { job: "users.email.reseal", table: "users", column: "email_ciphertext", rowKind: "id", context: { table: "users", column: "email" } },
  { job: "users.display_name.reseal", table: "users", column: "display_name_ciphertext", rowKind: "id", context: { table: "users", column: "display_name" } },
  { job: "orders.shipping.reseal", table: "orders", column: "shipping_ciphertext", rowKind: "id", context: { table: "orders", column: "shipping" } },
  { job: "seller_profiles.contact.reseal", table: "seller_profiles", column: "contact_ciphertext", rowKind: "id", context: { table: "seller_profiles", column: "contact" } },
  { job: "order_disputes.details.reseal", table: "order_disputes", column: "details_ciphertext", rowKind: "id", context: { table: "order_disputes", column: "details" } },
  { job: "cart_items.input_value.reseal", table: "cart_items", column: "input_value_ciphertext", rowKind: "cart_line", context: { table: "cart_items", column: "input_value" } },
  { job: "order_items.delivery_info.reseal", table: "order_items", column: "delivery_info_ciphertext", rowKind: "order_line", context: { table: "order_items", column: "delivery_info" } },
  { job: "order_items.fulfillment_target.reseal", table: "order_items", column: "fulfillment_target_ciphertext", rowKind: "order_line", context: { table: "order_items", column: "fulfillment_target" } },
  { job: "account_sessions.user_agent.reseal", table: "account_sessions", column: "user_agent_ciphertext", rowKind: "id", context: { table: "account_sessions", column: "user_agent" } },
];

const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** SQL text of the row identifier, as used in the AAD. */
function rowIdExpr(kind: RowKind): SQL {
  if (kind === "id") return sql`id::text`;
  if (kind === "cart_line") return sql`cart_id::text || '-' || product_id::text`;
  return sql`order_id::text || '-' || product_id::text`;
}

/** Match one row by its identifier, using the indexed key columns. */
function matchRow(kind: RowKind, rowId: string): SQL {
  if (kind === "id") return sql`id = ${rowId}::uuid`;
  const parent = rowId.slice(0, 36);
  const productId = Number(rowId.slice(37));
  if (!UUID_TEXT.test(parent) || !Number.isInteger(productId) || rowId[36] !== "-") {
    throw new Error("Malformed line row identifier");
  }
  return kind === "cart_line"
    ? sql`cart_id = ${parent}::uuid AND product_id = ${productId}`
    : sql`order_id = ${parent}::uuid AND product_id = ${productId}`;
}

/**
 * Re-encrypt every sealed value that was produced under a key other than the
 * active one. Used after `FIELD_ENCRYPTION_KEY` is rotated. The previous key
 * must still be listed in `FIELD_ENCRYPTION_PREVIOUS_KEYS` while this runs.
 */
export async function resealAllToActiveKey(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport[]> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const reports: JobReport[] = [];
  for (const target of RESEAL_TARGETS) {
    reports.push(await resealColumn(database, target, keyring, batchSize, options.dryRun === true));
  }
  return reports;
}

async function resealColumn(
  database: FieldDatabase,
  target: ResealTarget,
  keyring: FieldKeyring,
  batchSize: number,
  dryRun: boolean,
): Promise<JobReport> {
  const table = sql.identifier(target.table);
  const column = sql.identifier(target.column);
  const stale = sql`${column} IS NOT NULL AND split_part(${column}, ':', 2) <> ${keyring.activeKeyId}`;
  const counted = rowsOf<{ count: number }>(
    await database.execute(sql`SELECT count(*)::int AS count FROM ${table} WHERE ${stale}`),
  );
  const pending = Number(counted[0]?.count ?? 0);
  if (dryRun) return { job: target.job, pending, changed: 0 };
  const keyExpr = rowIdExpr(target.rowKind);

  let changed = 0;
  for (;;) {
    const batch = rowsOf<{ id: string; value: string }>(
      await database.execute(
        sql`SELECT ${keyExpr} AS id, ${column} AS value FROM ${table} WHERE ${stale} ORDER BY ${keyExpr} LIMIT ${batchSize}`,
      ),
    );
    if (batch.length === 0) break;

    let progressed = 0;
    for (const row of batch) {
      if (!isSealedField(row.value)) continue;
      const context = fieldContext(target.context.table, target.context.column, row.id);
      const resealed = sealField(openField(row.value, context, keyring), context, keyring);
      // Guarded on the exact value read: a concurrent writer wins and this
      // row is simply picked up again on the next run.
      const written = rowsOf<{ id: string }>(
        await database.execute(
          sql`UPDATE ${table} SET ${column} = ${resealed} WHERE ${matchRow(target.rowKind, row.id)} AND ${column} = ${row.value} RETURNING ${keyExpr} AS id`,
        ),
      );
      progressed += written.length;
    }
    changed += progressed;
    if (progressed === 0) break;
  }
  return { job: target.job, pending, changed };
}

/**
 * Recompute every user blind index with the active blind-index key. Run after
 * `FIELD_BLIND_INDEX_KEY` changes: login and recovery lookups fail until this
 * completes, so it belongs in a planned maintenance window.
 */
export async function reindexUserEmails(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport> {
  const keyring = options.keyring ?? currentFieldKeyring();
  const batchSize = batchOf(options);
  const sealedWhere = isNotNull(users.emailCiphertext);
  const pending = await countRows(database, users, sealedWhere);
  if (options.dryRun) return { job: "users.email.reindex", pending, changed: 0 };

  let changed = 0;
  let cursor = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const rows = await database
      .select({ id: users.id, emailCiphertext: users.emailCiphertext, emailBlindIndex: users.emailBlindIndex })
      .from(users)
      .where(and(sealedWhere, sql`${users.id} > ${cursor}::uuid`))
      .orderBy(users.id)
      .limit(batchSize);
    if (rows.length === 0) break;

    for (const row of rows) {
      const email = openField(row.emailCiphertext!, fieldContext("users", "email", row.id), keyring);
      const expected = blindIndex("email", email, keyring);
      if (expected === row.emailBlindIndex) continue;
      const current = row.emailBlindIndex === null ? isNull(users.emailBlindIndex) : eq(users.emailBlindIndex, row.emailBlindIndex);
      const updated = await database
        .update(users)
        .set({ emailBlindIndex: expected })
        .where(and(eq(users.id, row.id), current))
        .returning({ id: users.id });
      changed += updated.length;
    }
    cursor = rows[rows.length - 1]!.id;
  }
  return { job: "users.email.reindex", pending, changed };
}

/** Run every legacy-to-sealed conversion in dependency-free order. */
export async function sealAllLegacyData(database: FieldDatabase, options: JobOptions = {}): Promise<JobReport[]> {
  return [
    await sealLegacyUsers(database, options),
    await sealLegacyOrders(database, options),
    await sealLegacySellers(database, options),
    await sealLegacyDisputes(database, options),
    await sealLegacyCartInputs(database, options),
    await sealLegacyOrderItems(database, options),
    await sealLegacySessions(database, options),
  ];
}
