import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  walletTransferEvents,
  walletTransferOrders,
  walletTransferRoutes,
  type WalletTransferOrder,
} from "@/lib/db";
import { newTransferNumber } from "@/lib/order-number";
import {
  computeTransferFee,
  isAmountWithinRouteBounds,
  type FeeQuote,
} from "./fees";
import {
  ACTIVE_TRANSFER_STATUSES,
  canTransition,
  type TransferStatus,
} from "./state-machine";
import type { WalletDestination, WalletSource } from "./wallets";

/**
 * Wallet-transfer persistence — the only way application code changes these
 * tables. Every write:
 *
 *  - runs as the authenticated user (ownership is a WHERE clause, never a
 *    body field);
 *  - is compare-and-set on the expected current status, so a concurrent
 *    transition wins or loses atomically;
 *  - records a `wallet_transfer_events` row in the same transaction;
 *  - relies on the database (partial unique index + guard trigger) as the
 *    final authority for the one-active rule and field immutability.
 */

/**
 * Drizzle wraps driver failures (`error.cause` carries the PostgreSQL
 * fields), so uniqueness must be detected through the whole cause chain —
 * otherwise a legitimate replay race surfaces as a 500 instead of the
 * original order.
 */
function hasUniqueViolation(error: unknown, constraint?: string): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && typeof current === "object" && current !== null;
    depth += 1
  ) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (
      candidate.code === "23505" &&
      (constraint === undefined || candidate.constraint === constraint)
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

function isUniqueViolationOn(error: unknown, name: string): boolean {
  return hasUniqueViolation(error, name);
}

function isUniqueViolation(error: unknown): boolean {
  return hasUniqueViolation(error);
}

export type CreateTransferResult =
  | { outcome: "created"; order: WalletTransferOrder }
  | { outcome: "replayed"; order: WalletTransferOrder }
  | { outcome: "active-exists"; orderNumber: string }
  | { outcome: "idempotency-conflict" }
  | { outcome: "route-unavailable" }
  | {
      outcome: "amount-out-of-range";
      minAmountMinor: number;
      maxAmountMinor: number;
    };

export interface CreateTransferInput {
  userId: string;
  source: WalletSource;
  destination: WalletDestination;
  amountMinor: number;
  idempotencyKey: string;
}

export async function createTransferOrder(
  input: CreateTransferInput,
): Promise<CreateTransferResult> {
  try {
    const created = await db.transaction(async (tx) => {
      const [route] = await tx
        .select()
        .from(walletTransferRoutes)
        .where(
          and(
            eq(walletTransferRoutes.source, input.source),
            eq(walletTransferRoutes.destination, input.destination),
            eq(walletTransferRoutes.active, true),
          ),
        )
        .limit(1);
      if (!route) return { outcome: "route-unavailable" as const };
      if (
        !isAmountWithinRouteBounds(input.amountMinor, {
          minAmountMinor: route.minAmountMinor,
          maxAmountMinor: route.maxAmountMinor,
        })
      ) {
        return {
          outcome: "amount-out-of-range" as const,
          minAmountMinor: route.minAmountMinor,
          maxAmountMinor: route.maxAmountMinor,
        };
      }
      // The fee is recomputed here from the route row as it exists right
      // now — a client-supplied fee/total never enters this function.
      const quote: FeeQuote = computeTransferFee(input.amountMinor, {
        feePercentBps: route.feePercentBps,
        feeFixedMinor: route.feeFixedMinor,
      });
      const [order] = await tx
        .insert(walletTransferOrders)
        .values({
          userId: input.userId,
          orderNumber: newTransferNumber(),
          source: input.source,
          destination: input.destination,
          amountMinor: input.amountMinor,
          feeMinor: quote.feeMinor,
          totalMinor: quote.totalMinor,
          feeSnapshot: {
            routeId: route.id,
            feePercentBps: route.feePercentBps,
            feeFixedMinor: route.feeFixedMinor,
          },
          idempotencyKey: input.idempotencyKey,
          status: "pending",
        })
        .returning();
      if (!order) throw new Error("transfer insert returned no row");
      await tx.insert(walletTransferEvents).values({
        orderId: order.id,
        actorUserId: input.userId,
        actorRole: "user",
        action: "created",
        fromStatus: null,
        toStatus: "pending",
      });
      return { outcome: "created" as const, order };
    });
    return created;
  } catch (error) {
    // Race outcomes are decided by the storage layer, not by a pre-check.
    if (isUniqueViolation(error)) {
      const onIdempotency = isUniqueViolationOn(
        error,
        "wallet_transfer_orders_idempotency_unique",
      );
      const onActive = isUniqueViolationOn(
        error,
        "wallet_transfer_orders_active_user_idx",
      );
      // Replay first: the same submission (same key + same payload) must
      // return the original order even if the active index fired first.
      const [existingByKey] = await db
        .select()
        .from(walletTransferOrders)
        .where(eq(walletTransferOrders.idempotencyKey, input.idempotencyKey))
        .limit(1);
      if (
        existingByKey &&
        existingByKey.userId === input.userId &&
        existingByKey.source === input.source &&
        existingByKey.destination === input.destination &&
        existingByKey.amountMinor === input.amountMinor
      ) {
        return { outcome: "replayed", order: existingByKey };
      }
      if (onIdempotency && !onActive) return { outcome: "idempotency-conflict" };
      const [active] = await db
        .select({
          orderNumber: walletTransferOrders.orderNumber,
        })
        .from(walletTransferOrders)
        .where(
          and(
            eq(walletTransferOrders.userId, input.userId),
            inArray(walletTransferOrders.status, ACTIVE_TRANSFER_STATUSES),
          ),
        )
        .limit(1);
      if (active) return { outcome: "active-exists", orderNumber: active.orderNumber };
      if (onIdempotency) return { outcome: "idempotency-conflict" };
    }
    throw error;
  }
}

export async function listTransfersForUser(
  userId: string,
  limit = 20,
): Promise<WalletTransferOrder[]> {
  return db
    .select()
    .from(walletTransferOrders)
    .where(eq(walletTransferOrders.userId, userId))
    .orderBy(desc(walletTransferOrders.createdAt))
    .limit(limit);
}

export async function getActiveTransferForUser(
  userId: string,
): Promise<WalletTransferOrder | null> {
  const [row] = await db
    .select()
    .from(walletTransferOrders)
    .where(
      and(
        eq(walletTransferOrders.userId, userId),
        inArray(walletTransferOrders.status, ACTIVE_TRANSFER_STATUSES),
      ),
    )
    .orderBy(desc(walletTransferOrders.createdAt))
    .limit(1);
  return row ?? null;
}

/** IDOR-safe lookup: ownership is part of the WHERE clause. */
export async function getTransferForUser(
  userId: string,
  idOrNumber: string,
): Promise<WalletTransferOrder | null> {
  const uuidLike =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      idOrNumber,
    );
  const [row] = await db
    .select()
    .from(walletTransferOrders)
    .where(
      and(
        eq(walletTransferOrders.userId, userId),
        uuidLike
          ? eq(walletTransferOrders.id, idOrNumber.toLowerCase())
          : eq(walletTransferOrders.orderNumber, idOrNumber),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type SubmitReferenceResult =
  | { outcome: "submitted"; order: WalletTransferOrder }
  | { outcome: "not-found" }
  | { outcome: "invalid-state"; status: TransferStatus }
  | { outcome: "conflict" };

/**
 * Attach the customer's wallet transaction reference — once the review has
 * started the value is locked (database trigger + status gate here).
 */
export async function submitPaymentReference(
  userId: string,
  idOrNumber: string,
  reference: string,
): Promise<SubmitReferenceResult> {
  const existing = await getTransferForUser(userId, idOrNumber);
  if (!existing) return { outcome: "not-found" };
  const from = existing.status as TransferStatus;
  if (from !== "pending" && from !== "awaiting_verification") {
    return { outcome: "invalid-state", status: from };
  }
  const to: TransferStatus = "awaiting_verification";
  if (!canTransition(from, to, "user")) return { outcome: "invalid-state", status: from };

  const [updated] = await db
    .update(walletTransferOrders)
    .set({
      paymentReference: reference,
      paymentReferenceSubmittedAt: new Date(),
      status: to,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(walletTransferOrders.id, existing.id),
        eq(walletTransferOrders.userId, userId),
        eq(walletTransferOrders.status, from),
        sql`${walletTransferOrders.paymentReference} IS NULL`,
      ),
    )
    .returning();
  if (!updated) {
    // Someone else changed the row first (double click / concurrent cancel).
    const fresh = await getTransferForUser(userId, idOrNumber);
    if (!fresh) return { outcome: "not-found" };
    return { outcome: "conflict" };
  }
  await db.insert(walletTransferEvents).values({
    orderId: updated.id,
    actorUserId: userId,
    actorRole: "user",
    action: "reference_submitted",
    fromStatus: from,
    toStatus: to,
  });
  return { outcome: "submitted", order: updated };
}

export type CancelTransferResult =
  | { outcome: "cancelled"; order: WalletTransferOrder }
  | { outcome: "not-found" }
  | { outcome: "invalid-state"; status: TransferStatus }
  | { outcome: "conflict" };

/** The customer may withdraw their own request only before review starts. */
export async function cancelTransfer(
  userId: string,
  idOrNumber: string,
): Promise<CancelTransferResult> {
  const existing = await getTransferForUser(userId, idOrNumber);
  if (!existing) return { outcome: "not-found" };
  const from = existing.status as TransferStatus;
  if (!canTransition(from, "cancelled", "user")) {
    return { outcome: "invalid-state", status: from };
  }
  const [updated] = await db
    .update(walletTransferOrders)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(walletTransferOrders.id, existing.id),
        eq(walletTransferOrders.userId, userId),
        eq(walletTransferOrders.status, from),
      ),
    )
    .returning();
  if (!updated) return { outcome: "conflict" };
  await db.insert(walletTransferEvents).values({
    orderId: updated.id,
    actorUserId: userId,
    actorRole: "user",
    action: "cancelled",
    fromStatus: from,
    toStatus: "cancelled",
  });
  return { outcome: "cancelled", order: updated };
}

export type AdvanceTransferResult =
  | { outcome: "advanced"; order: WalletTransferOrder }
  | { outcome: "not-found" }
  | { outcome: "invalid-transition"; status: TransferStatus }
  | { outcome: "conflict" };

/**
 * Admin/ops transition — used by the local-only `npm run ops` CLI (S-25:
 * there is no web admin). Compare-and-set on the current status keeps two
 * concurrent advances from both landing.
 */
export async function advanceTransferForAdmin(
  orderNumber: string,
  to: TransferStatus,
  detail = "",
): Promise<AdvanceTransferResult> {
  const [existing] = await db
    .select()
    .from(walletTransferOrders)
    .where(eq(walletTransferOrders.orderNumber, orderNumber))
    .limit(1);
  if (!existing) return { outcome: "not-found" };
  const from = existing.status as TransferStatus;
  if (!canTransition(from, to, "admin")) {
    return { outcome: "invalid-transition", status: from };
  }
  const [updated] = await db
    .update(walletTransferOrders)
    .set({ status: to, updatedAt: new Date() })
    .where(
      and(
        eq(walletTransferOrders.id, existing.id),
        eq(walletTransferOrders.status, from),
      ),
    )
    .returning();
  if (!updated) return { outcome: "conflict" };
  await db.insert(walletTransferEvents).values({
    orderId: updated.id,
    actorUserId: null,
    actorRole: "admin",
    action: "status_advanced",
    fromStatus: from,
    toStatus: to,
    detail: detail.slice(0, 256),
  });
  return { outcome: "advanced", order: updated };
}

export type RouteQuoteResult =
  | { outcome: "quoted"; route: WalletRouteRow; quote: FeeQuote }
  | { outcome: "route-unavailable" }
  | {
      outcome: "amount-out-of-range";
      minAmountMinor: number;
      maxAmountMinor: number;
    };

export type WalletRouteRow = typeof walletTransferRoutes.$inferSelect;

/** Server-side quote used by the form; the create path recomputes anyway. */
export async function quoteTransferRoute(
  source: WalletSource,
  destination: WalletDestination,
  amountMinor: number,
): Promise<RouteQuoteResult> {
  const [route] = await db
    .select()
    .from(walletTransferRoutes)
    .where(
      and(
        eq(walletTransferRoutes.source, source),
        eq(walletTransferRoutes.destination, destination),
        eq(walletTransferRoutes.active, true),
      ),
    )
    .limit(1);
  if (!route) return { outcome: "route-unavailable" };
  if (
    !isAmountWithinRouteBounds(amountMinor, {
      minAmountMinor: route.minAmountMinor,
      maxAmountMinor: route.maxAmountMinor,
    })
  ) {
    return {
      outcome: "amount-out-of-range",
      minAmountMinor: route.minAmountMinor,
      maxAmountMinor: route.maxAmountMinor,
    };
  }
  return {
    outcome: "quoted",
    route,
    quote: computeTransferFee(amountMinor, {
      feePercentBps: route.feePercentBps,
      feeFixedMinor: route.feeFixedMinor,
    }),
  };
}

/** Every active corridor, grouped for the request form. */
export async function listActiveRoutes(): Promise<WalletRouteRow[]> {
  return db
    .select()
    .from(walletTransferRoutes)
    .where(eq(walletTransferRoutes.active, true))
    .orderBy(walletTransferRoutes.source, walletTransferRoutes.destination);
}

/** Ordered audit trail for one order (newest last). */
export async function listTransferEvents(orderId: string) {
  return db
    .select()
    .from(walletTransferEvents)
    .where(eq(walletTransferEvents.orderId, orderId))
    .orderBy(walletTransferEvents.id);
}

/** Wire shape for the owning customer — the raw idempotency digest never leaves. */
export function publicTransfer(order: WalletTransferOrder) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    source: order.source,
    destination: order.destination,
    amountMinor: order.amountMinor,
    feeMinor: order.feeMinor,
    totalMinor: order.totalMinor,
    currency: order.currency,
    status: order.status,
    paymentReference: order.paymentReference,
    paymentReferenceSubmittedAt: order.paymentReferenceSubmittedAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
