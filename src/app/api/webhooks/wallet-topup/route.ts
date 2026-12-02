import { NextRequest, NextResponse } from "next/server";
import { and, eq, lte, sql } from "drizzle-orm";
import { db, walletAccounts, walletLedger } from "@/lib/db";
import { verifyWalletWebhookSignature } from "@/lib/wallet-webhook";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { activeBanForRequest, recordThreat } from "@/lib/security/threat-shield";
import { clientKey, enforceRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Postgres `integer` ceiling: a balance above this cannot be stored. */
const INT4_MAX = 2_147_483_647;

const noStore = { "Cache-Control": "no-store" } as const;

function denied(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status, headers: noStore });
}

/**
 * Signed wallet top-up webhook.
 *
 * The endpoint moves money, so it is guarded exactly like a browser-facing
 * mutation plus its own signature check:
 *
 *  1. bounded body read (no unbounded buffering);
 *  2. per-client rate limit and an active-ban check — an unsigned flood must
 *     not be able to drive database work, and a banned actor is refused before
 *     the HMAC is even computed;
 *  3. HMAC + timestamp verification; a bad signature is a **tier-1**
 *     `state_tampering` signal (a forged money event), not just a log line;
 *  4. the credit is applied with a conditional update that cannot overflow
 *     `integer`, so a hostile amount can never abort the transaction halfway.
 */
export async function POST(req: NextRequest) {
  const announcedLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(announcedLength) && announcedLength > 8192) return denied("BODY_TOO_LARGE", 413);

  if (!(await enforceRateLimit("wallet-topup", [clientKey(req)], 60, 60_000))) {
    await recordThreat(req, "rate_limit_abuse", { detail: "wallet-topup" });
    return denied("RATE_LIMITED", 429);
  }

  try {
    if (await activeBanForRequest(req)) return denied("REQUEST_REJECTED", 403);
  } catch {
    // Fail open on the lookup only; the signature check below still decides.
  }

  const reader = req.body?.getReader();
  if (!reader) return denied("INVALID_BODY", 400);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > 8192) {
      await reader.cancel();
      return denied("BODY_TOO_LARGE", 413);
    }
    chunks.push(value);
  }
  let rawBody: string;
  try {
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawBody = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return denied("INVALID_BODY", 400);
  }

  const validSignature = verifyWalletWebhookSignature({
    secret: process.env.WALLET_TOPUP_WEBHOOK_SECRET,
    timestamp: req.headers.get("x-wallet-timestamp"),
    signature: req.headers.get("x-wallet-signature"),
    rawBody,
  });
  if (!validSignature) {
    // A signed money event that fails verification is a forgery attempt:
    // record it as the tier-1 `state_tampering` signal so the actor is banned
    // like any other certain adversary, and audit it for the owner.
    await recordThreat(req, "state_tampering", { detail: "wallet_topup_signature" });
    await recordSecurityEvent("wallet_topup_rejected", null, "signature_or_timestamp_invalid");
    return denied("REQUEST_REJECTED", 401);
  }

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return denied("INVALID_BODY", 400);
  }
  if (!event || typeof event !== "object") return denied("INVALID_BODY", 400);
  const body = event as Record<string, unknown>;
  const userId = typeof body.userId === "string" ? body.userId : "";
  const eventId = typeof body.eventId === "string" ? body.eventId : "";
  const amountCents = body.amountCents;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) ||
    !/^[A-Za-z0-9._:-]{1,120}$/.test(eventId) ||
    !Number.isSafeInteger(amountCents) ||
    (amountCents as number) < 1 ||
    (amountCents as number) > INT4_MAX
  ) {
    return denied("INVALID_INPUT", 400);
  }
  const amount = amountCents as number;

  try {
    const accepted = await db.transaction(async (tx) => {
      await tx.insert(walletAccounts).values({ userId, balanceCents: 0 }).onConflictDoNothing();
      const [wallet] = await tx
        .select({ balanceCents: walletAccounts.balanceCents })
        .from(walletAccounts)
        .where(eq(walletAccounts.userId, userId))
        .for("update")
        .limit(1);
      if (!wallet) return "missing" as const;

      // The conditional ceiling is checked before the write: overflowing
      // `integer` would abort the whole transaction with an opaque 22003.
      if (wallet.balanceCents > INT4_MAX - amount) return "overflow" as const;

      const [entry] = await tx
        .insert(walletLedger)
        .values({
          userId,
          entryType: "credit_topup",
          direction: "credit",
          amountCents: amount,
          currency: "USD",
          idempotencyKey: `topup:${eventId}`,
          description: "Wallet top-up",
        })
        .onConflictDoNothing({ target: walletLedger.idempotencyKey })
        .returning({ id: walletLedger.id });
      if (!entry) return "replayed" as const;

      const credited = await tx
        .update(walletAccounts)
        .set({
          balanceCents: sql`${walletAccounts.balanceCents} + ${amount}`,
          updatedAt: new Date(),
        })
        // Belt and braces: the same ceiling, re-asserted on the row itself.
        .where(
          and(
            eq(walletAccounts.userId, userId),
            lte(walletAccounts.balanceCents, INT4_MAX - amount),
          ),
        )
        .returning({ userId: walletAccounts.userId });
      if (credited.length !== 1) throw new Error("WALLET_BALANCE_OVERFLOW");
      return "accepted" as const;
    });

    if (accepted === "overflow") {
      await recordSecurityEvent("wallet_topup_rejected", userId, "balance_overflow");
      return denied("WALLET_BALANCE_OVERFLOW", 409);
    }
    if (accepted === "missing") {
      await recordSecurityEvent("wallet_topup_rejected", userId, "wallet_missing");
      return denied("WALLET_NOT_FOUND", 409);
    }
    if (accepted === "accepted") {
      await recordSecurityEvent("wallet_topup_accepted", userId, "signed_topup_credited");
    }
    return NextResponse.json(
      { ok: true, accepted: accepted === "accepted" },
      { headers: noStore },
    );
  } catch (error) {
    if (error instanceof Error && error.message === "WALLET_BALANCE_OVERFLOW") {
      await recordSecurityEvent("wallet_topup_rejected", userId, "balance_overflow");
      return denied("WALLET_BALANCE_OVERFLOW", 409);
    }
    await recordSecurityEvent("wallet_topup_rejected", userId, "topup_transaction_failed");
    return NextResponse.json({ ok: false, error: "TOPUP_FAILED" }, { status: 500, headers: noStore });
  }
}
