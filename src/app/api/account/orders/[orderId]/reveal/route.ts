import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { db } from "@/lib/db";
import { revealOrderCodesInTransaction } from "@/lib/security/fulfillment-vault";
import { parseOrderReference } from "@/lib/validation";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ orderId: string }> };

/**
 * One-time delivery reveal (S-26).
 *
 * The path segment accepts either the order's UUID (order centre links) or the
 * buyer-visible order number (`EV-…`, as printed on `/checkout/success`). Both
 * forms are resolved inside the transaction with `orders.user_id = session
 * user`, so the reference never widens access: a foreign or missing order is
 * indistinguishable from an unknown one and answers `404`.
 */
export async function POST(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  try {
    const user = await getCurrentAccountUser();
    if (!user) return jsonError("AUTH_REQUIRED", 401);

    const { orderId } = await context.params;
    if (!parseOrderReference(orderId)) return jsonError("ORDER_NOT_FOUND", 404);

    if (!(await enforceAuthRateLimit(request, "fulfillment-reveal", user.email, { windowMs: 10 * 60_000, ipLimit: 8, emailLimit: 5 }))) {
      return jsonError("RATE_LIMITED", 429);
    }
    const codes = await db.transaction((tx) => revealOrderCodesInTransaction(tx, orderId, user.id));
    if (!codes.length) return jsonError("ORDER_NOT_FOUND", 404);
    await recordSecurityEvent("fulfillment_code_revealed", user.id, `${codes.length} code(s)`);
    return jsonOk({ codes });
  } catch (error) {
    if (error instanceof Error && error.message === "FULFILLMENT_ALREADY_REVEALED") {
      return jsonError("FULFILLMENT_ALREADY_REVEALED", 409);
    }
    return handleUnexpected("fulfillment-reveal", error);
  }
}
