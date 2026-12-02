import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { parseTransferReference } from "@/lib/validation";
import { cancelTransfer, publicTransfer } from "@/lib/wallet-transfer/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/**
 * Cancel the customer's OWN request while it is still pre-review. The
 * state machine (user role) decides whether `cancelled` is reachable from
 * the current status; the UPDATE is compare-and-set, so a concurrent
 * transition cannot be overwritten.
 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const guard = await guardMutatingRequest(req);
    if (guard) return guard;

    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);
    if (
      !(await enforceRateLimit("wallet_transfer_cancel", [clientKey(req)], 10, 60_000))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const { id } = await context.params;
    const reference = parseTransferReference(id);
    if (!reference) return jsonError("TRANSFER_NOT_FOUND", 404);

    const result = await cancelTransfer(user.id, reference.value);
    if (result.outcome === "not-found") return jsonError("TRANSFER_NOT_FOUND", 404);
    if (result.outcome === "invalid-state") {
      return jsonError("INVALID_TRANSFER_STATE", 409, { status: [result.status] });
    }
    if (result.outcome === "conflict") return jsonError("TRANSFER_CONFLICT", 409);

    await recordSecurityEvent(
      "wallet_transfer_cancelled",
      user.id,
      result.order.orderNumber,
    );
    return jsonOk({ order: publicTransfer(result.order) });
  } catch (error) {
    return handleUnexpected("wallet-transfer-cancel", error);
  }
}
