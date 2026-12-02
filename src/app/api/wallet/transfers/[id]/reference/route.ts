import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { readAuthJson } from "@/lib/security/auth-http";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { walletTransferReferenceSchema, parseTransferReference } from "@/lib/validation";
import { publicTransfer, submitPaymentReference } from "@/lib/wallet-transfer/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/**
 * Submit the customer's wallet transaction reference for their OWN request.
 *
 * This never verifies a payment: it only attaches evidence to a `pending`
 * (or `awaiting_verification`) order. `paid` / `completed` states remain
 * unreachable from any customer-facing endpoint — they come exclusively
 * from the authorized server-side process (ops CLI).
 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const guard = await guardMutatingRequest(req);
    if (guard) return guard;

    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);
    if (
      !(await enforceRateLimit("wallet_transfer_reference", [clientKey(req)], 10, 60_000))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const { id } = await context.params;
    const reference = parseTransferReference(id);
    if (!reference) return jsonError("TRANSFER_NOT_FOUND", 404);

    const body = await readAuthJson(req);
    if (!body.ok) return jsonError("INVALID_BODY", 400);
    // Unknown keys (including any `status`/`approved` a client might add)
    // are stripped here — they can never reach the database.
    const parsed = walletTransferReferenceSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        400,
        parsed.error.flatten().fieldErrors,
      );
    }

    const result = await submitPaymentReference(
      user.id,
      reference.value,
      parsed.data.reference,
    );
    if (result.outcome === "not-found") return jsonError("TRANSFER_NOT_FOUND", 404);
    if (result.outcome === "invalid-state") {
      return jsonError("INVALID_TRANSFER_STATE", 409, { status: [result.status] });
    }
    if (result.outcome === "conflict") return jsonError("TRANSFER_CONFLICT", 409);

    await recordSecurityEvent(
      "wallet_transfer_reference_submitted",
      user.id,
      result.order.orderNumber,
    );
    return jsonOk({ order: publicTransfer(result.order) });
  } catch (error) {
    return handleUnexpected("wallet-transfer-reference", error);
  }
}
