import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { walletTransferCreateSchema } from "@/lib/validation";
import { quoteTransferRoute } from "@/lib/wallet-transfer/service";

export const dynamic = "force-dynamic";

/**
 * Server-side fee quote for the transfer form. The numbers shown here are
 * recomputed on creation from the route row as it exists then — a quote is
 * informational, never an instruction.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentAccountUser().catch(() => null);
    if (!user) return jsonError("AUTH_REQUIRED", 401);
    if (
      !(await enforceRateLimit("wallet_transfer_quote", [clientKey(req)], 30, 60_000))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const url = new URL(req.url);
    const rawAmount = Number(url.searchParams.get("amountMinor"));
    const parsed = walletTransferCreateSchema.safeParse({
      source: url.searchParams.get("source"),
      destination: url.searchParams.get("destination"),
      amountMinor: rawAmount,
    });
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        400,
        parsed.error.flatten().fieldErrors,
      );
    }

    const result = await quoteTransferRoute(
      parsed.data.source,
      parsed.data.destination,
      parsed.data.amountMinor,
    );
    if (result.outcome === "route-unavailable") {
      return jsonError("ROUTE_UNAVAILABLE", 404);
    }
    if (result.outcome === "amount-out-of-range") {
      return jsonError("AMOUNT_OUT_OF_RANGE", 400, {
        amountMinor: [
          String(result.minAmountMinor),
          String(result.maxAmountMinor),
        ],
      });
    }
    return jsonOk({
      amountMinor: parsed.data.amountMinor,
      feeMinor: result.quote.feeMinor,
      totalMinor: result.quote.totalMinor,
      feePercentBps: result.route.feePercentBps,
      feeFixedMinor: result.route.feeFixedMinor,
      minAmountMinor: result.route.minAmountMinor,
      maxAmountMinor: result.route.maxAmountMinor,
    });
  } catch (error) {
    return handleUnexpected("wallet-transfer-quote", error);
  }
}
