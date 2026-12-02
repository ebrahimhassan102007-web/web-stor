import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { parseTransferReference } from "@/lib/validation";
import {
  getTransferForUser,
  listTransferEvents,
  publicTransfer,
} from "@/lib/wallet-transfer/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/**
 * One transfer request, scoped to the signed-in owner. Someone else's id
 * answers `404` — never `403` — so the endpoint cannot be used to probe
 * whether an order number exists (IDOR).
 */
export async function GET(_req: NextRequest, context: Context) {
  try {
    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);

    const { id } = await context.params;
    const reference = parseTransferReference(id);
    if (!reference) return jsonError("TRANSFER_NOT_FOUND", 404);

    const order = await getTransferForUser(user.id, reference.value);
    if (!order) return jsonError("TRANSFER_NOT_FOUND", 404);

    const events = await listTransferEvents(order.id);
    return jsonOk({
      order: publicTransfer(order),
      events: events.map((event) => ({
        action: event.action,
        actorRole: event.actorRole,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        detail: event.detail,
        createdAt: event.createdAt,
      })),
    });
  } catch (error) {
    return handleUnexpected("wallet-transfer-detail", error);
  }
}
