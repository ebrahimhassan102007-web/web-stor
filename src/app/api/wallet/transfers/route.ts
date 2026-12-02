import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import {
  guardMutatingRequest,
  noteRejectedBody,
  rejectHoneypot,
} from "@/lib/security/request-guard";
import { isHoneypotTripped } from "@/lib/security/honeypot";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { readJsonBody, JSON_BODY_STATUS } from "@/lib/security/read-json";
import { getAuthSecret } from "@/lib/security/auth-core";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { walletTransferCreateSchema } from "@/lib/validation";
import {
  isClientIdempotencyKey,
  scopedTransferIdempotencyDigest,
} from "@/lib/wallet-transfer/idempotency";
import {
  createTransferOrder,
  getActiveTransferForUser,
  listTransfersForUser,
  publicTransfer,
} from "@/lib/wallet-transfer/service";

export const dynamic = "force-dynamic";

/** The customer's own transfer requests (never anyone else's — IDOR-safe). */
export async function GET() {
  try {
    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);
    const [transfers, active] = await Promise.all([
      listTransfersForUser(user.id),
      getActiveTransferForUser(user.id),
    ]);
    return jsonOk({
      transfers: transfers.map(publicTransfer),
      activeOrderNumber: active?.orderNumber ?? null,
    });
  } catch (error) {
    return handleUnexpected("wallet-transfers-list", error);
  }
}

/**
 * Create a transfer request.
 *
 * Server owns everything that matters: the fee and total are recomputed
 * from the route row inside the transaction, status starts at `pending`,
 * ownership is the session user, and the partial unique index in the
 * database rejects a second active request even when two POSTs race.
 * The required `Idempotency-Key` header makes retries return the original
 * order instead of creating a duplicate.
 */
export async function POST(req: NextRequest) {
  try {
    const guard = await guardMutatingRequest(req);
    if (guard) return guard;
    // Shed abusive traffic before any parsing; the per-user bucket below is
    // the one that actually protects the one-active rule from hammering.
    if (!(await enforceRateLimit("wallet_transfer", [clientKey(req)], 8, 60_000))) {
      return jsonError("RATE_LIMITED", 429);
    }

    const body = await readJsonBody(req, 16 * 1024);
    if (!body.ok) {
      await noteRejectedBody(req, body);
      return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
    }
    if (isHoneypotTripped(body.value)) return await rejectHoneypot(req);

    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);
    if (
      !(await enforceRateLimit("wallet_transfer", [`user:${user.id}`], 5, 60_000))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const parsed = walletTransferCreateSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        400,
        parsed.error.flatten().fieldErrors,
      );
    }

    const clientIdempotencyKey = req.headers.get("idempotency-key");
    if (!isClientIdempotencyKey(clientIdempotencyKey)) {
      return jsonError("IDEMPOTENCY_KEY_REQUIRED", 400);
    }
    const idempotencyKey = scopedTransferIdempotencyDigest(
      user.id,
      clientIdempotencyKey,
      getAuthSecret(),
    );

    const result = await createTransferOrder({
      userId: user.id,
      source: parsed.data.source,
      destination: parsed.data.destination,
      amountMinor: parsed.data.amountMinor,
      idempotencyKey,
    });

    switch (result.outcome) {
      case "created":
        await recordSecurityEvent(
          "wallet_transfer_created",
          user.id,
          result.order.orderNumber,
        );
        return jsonOk({ order: publicTransfer(result.order) }, { status: 201 });
      case "replayed":
        return jsonOk({
          order: publicTransfer(result.order),
          replayed: true,
        });
      case "active-exists":
        // The loser of a race (or a manual double POST) — same user, so
        // revealing their own active order number is safe and actionable.
        return jsonError("ACTIVE_TRANSFER_EXISTS", 409, {
          orderNumber: [result.orderNumber],
        });
      case "idempotency-conflict":
        return jsonError("IDEMPOTENCY_CONFLICT", 409);
      case "route-unavailable":
        return jsonError("ROUTE_UNAVAILABLE", 400);
      case "amount-out-of-range":
        return jsonError("AMOUNT_OUT_OF_RANGE", 400, {
          amountMinor: [
            String(result.minAmountMinor),
            String(result.maxAmountMinor),
          ],
        });
    }
  } catch (error) {
    return handleUnexpected("wallet-transfer-create", error);
  }
}
