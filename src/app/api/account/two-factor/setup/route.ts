import type { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/http";
import { readAccountSession } from "@/lib/security/account-session";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { readAuthJson } from "@/lib/security/auth-http";
import { verifyPassword } from "@/lib/security/auth-core";
import { setupTotp } from "@/lib/security/two-factor";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";

export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;
  // A session store outage is a 503, not a silent sign-out: the raw rejection
  // used to escape the handler before its `try` block.
  const session = await readAccountSession();
  if (session.status === "unavailable") return jsonError("TWO_FACTOR_UNAVAILABLE", 503);
  if (session.status === "anonymous") return jsonError("AUTH_REQUIRED", 401);
  const user = session.user;
  const body = await readAuthJson(request);
  if (!body.ok || typeof body.value !== "object" || body.value === null) return jsonError("INVALID_BODY", 400);
  const password = (body.value as { password?: unknown }).password;
  try {
    if (!(await enforceAuthRateLimit(request, "two-factor-setup", user.email, { windowMs: 15 * 60 * 1000, ipLimit: 8, emailLimit: 5 }))) return jsonError("RATE_LIMITED", 429);
    const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
    if (row?.passwordHash && (typeof password !== "string" || !(await verifyPassword(password, row.passwordHash)))) return jsonError("CONFIRMATION_REQUIRED", 401);
    const setup = await setupTotp(user.id, user.email);
    await recordSecurityEvent("totp_setup_started", user.id);
    return jsonOk(setup);
  } catch (error) {
    if (error instanceof Error && error.message === "TOTP_ALREADY_ENABLED") return jsonError("TOTP_ALREADY_ENABLED", 409);
    return jsonError("TWO_FACTOR_UNAVAILABLE", 503);
  }
}
