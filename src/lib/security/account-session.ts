import "server-only";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, accountSessions, pendingTwoFactorChallenges, users } from "@/lib/db";
import { isSessionLive } from "@/lib/security/account-session-policy";
import {
  createOpaqueSessionToken,
  hashOpaqueToken,
  isOpaqueToken,
} from "@/lib/security/auth-core";
import { openUserIdentity } from "@/lib/security/user-pii";
import { openSessionUserAgent, sealSessionUserAgent } from "@/lib/security/record-pii";
import { randomUUID } from "node:crypto";

export const ACCOUNT_SESSION_COOKIE = "evora_account_session";

/**
 * Truncated user-agent for the session list (S-09).
 *
 * Without it every row in "your active sessions" reads as an empty string, so
 * a victim cannot tell an attacker's browser from their own. The value is a
 * label, never an identifier: it is bounded and stripped of control bytes.
 */
export function sessionUserAgent(request?: Request): string {
  const raw = request?.headers.get("user-agent") ?? "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 256);
}
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
const LAST_USED_WRITE_THROTTLE_MS = 5 * 60 * 1000;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export type AccountUser = {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date | null;
  googleLinked: boolean;
  passwordLoginEnabled: boolean;
  role: string;
  createdAt: Date;
};

export async function getCurrentAccountUser(): Promise<AccountUser | null> {
  const store = await cookies();
  const token = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (!isOpaqueToken(token)) return null;

  const now = new Date();
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      emailCiphertext: users.emailCiphertext,
      displayName: users.displayName,
      displayNameCiphertext: users.displayNameCiphertext,
      emailVerifiedAt: users.emailVerifiedAt,
      googleSub: users.googleSub,
      passwordHash: users.passwordHash,
      role: users.role,
      createdAt: users.createdAt,
      sessionId: accountSessions.id,
      sessionExpiresAt: accountSessions.expiresAt,
      sessionLastUsedAt: accountSessions.lastUsedAt,
    })
    .from(accountSessions)
    .innerJoin(users, eq(accountSessions.userId, users.id))
    .where(
      and(
        eq(accountSessions.tokenHash, hashOpaqueToken(token)),
        gt(accountSessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row) return null;
  if (
    !isSessionLive(
      { expiresAt: row.sessionExpiresAt, lastUsedAt: row.sessionLastUsedAt },
      now,
    )
  ) {
    await db.delete(accountSessions).where(eq(accountSessions.id, row.sessionId));
    return null;
  }
  if (now.getTime() - row.sessionLastUsedAt.getTime() > LAST_USED_WRITE_THROTTLE_MS) {
    await db
      .update(accountSessions)
      .set({ lastUsedAt: now })
      .where(eq(accountSessions.id, row.sessionId))
      .catch(() => {});
  }
  // Decrypted only here, for the signed-in owner of this session. A sealed value
  // that cannot be authenticated throws and surfaces as "unavailable".
  const identity = openUserIdentity(row);
  return {
    id: row.id,
    email: identity.email,
    displayName: identity.displayName,
    emailVerifiedAt: row.emailVerifiedAt,
    googleLinked: Boolean(row.googleSub),
    passwordLoginEnabled: Boolean(row.passwordHash),
    role: row.role,
    createdAt: row.createdAt,
  };
}

export type AccountSessionRead =
  | { status: "ok"; user: AccountUser }
  | { status: "anonymous" }
  /** The session store could not be read (database unavailable). */
  | { status: "unavailable" };

/**
 * Session read that keeps "signed out" and "storage is down" apart.
 *
 * Collapsing both into `null` made a database blip look like a logout on every
 * account screen, and let the raw rejection escape route handlers that had not
 * opened their `try` block yet — which surfaced as an unhandled `500` instead
 * of the API's uniform `503`.
 */
export async function readAccountSession(): Promise<AccountSessionRead> {
  try {
    const user = await getCurrentAccountUser();
    return user ? { status: "ok", user } : { status: "anonymous" };
  } catch {
    return { status: "unavailable" };
  }
}

/** Issue an opaque, server-side session and rotate any current cookie. */
export async function createAccountSession(
  userId: string,
  userAgent = "",
): Promise<void> {
  const store = await cookies();
  const oldToken = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (isOpaqueToken(oldToken)) {
    await db
      .delete(accountSessions)
      .where(eq(accountSessions.tokenHash, hashOpaqueToken(oldToken)));
  }

  const token = createOpaqueSessionToken();
  await db
    .delete(accountSessions)
    .where(
      and(
        eq(accountSessions.userId, userId),
        lt(accountSessions.expiresAt, new Date()),
      ),
    );
  const sessionId = randomUUID();
  await db.insert(accountSessions).values({
    id: sessionId,
    userId,
    tokenHash: hashOpaqueToken(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    ...sealSessionUserAgent(sessionId, userAgent),
  });

  store.set(ACCOUNT_SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
}

/** Change credentials, rotate this browser's session token, revoke every other session atomically. */
export async function changePasswordAndRotateSession(input: { userId: string; expectedPasswordHash: string; nextPasswordHash: string }): Promise<boolean> {
  const store = await cookies();
  const oldToken = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (!isOpaqueToken(oldToken)) return false;
  const oldHash = hashOpaqueToken(oldToken);
  const token = createOpaqueSessionToken();
  const now = new Date();
  const changed = await db.transaction(async (tx) => {
    const [session] = await tx.select({ id: accountSessions.id }).from(accountSessions)
      .where(and(eq(accountSessions.userId, input.userId), eq(accountSessions.tokenHash, oldHash), gt(accountSessions.expiresAt, now)))
      .for("update").limit(1);
    if (!session) return false;
    const [updated] = await tx.update(users).set({ passwordHash: input.nextPasswordHash, updatedAt: now })
      .where(and(eq(users.id, input.userId), eq(users.passwordHash, input.expectedPasswordHash))).returning({ id: users.id });
    if (!updated) return false;
    await tx.update(accountSessions).set({ tokenHash: hashOpaqueToken(token), expiresAt: new Date(now.getTime() + SESSION_TTL_MS), lastUsedAt: now }).where(eq(accountSessions.id, session.id));
    await tx.delete(accountSessions).where(and(eq(accountSessions.userId, input.userId), ne(accountSessions.id, session.id)));
    // A credential change invalidates every half-finished login: a pending
    // 2FA challenge is an authentication ticket belonging to the OLD password.
    await tx.delete(pendingTwoFactorChallenges).where(eq(pendingTwoFactorChallenges.userId, input.userId));
    return true;
  });
  if (changed) store.set(ACCOUNT_SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
  return changed;
}

/** Revoke the current database session and expire its browser cookie. */
export async function clearAccountSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (isOpaqueToken(token)) {
    await db
      .delete(accountSessions)
      .where(eq(accountSessions.tokenHash, hashOpaqueToken(token)));
  }
  store.set(ACCOUNT_SESSION_COOKIE, "", cookieOptions(0));
}

/** Revoke all sessions except the authenticated current browser. */
export async function revokeOtherAccountSessions(userId: string): Promise<number> {
  const store = await cookies();
  const token = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (!isOpaqueToken(token)) return 0;
  const removed = await db.delete(accountSessions).where(and(eq(accountSessions.userId, userId), ne(accountSessions.tokenHash, hashOpaqueToken(token)))).returning({ id: accountSessions.id });
  return removed.length;
}

/** Revoke every session for a user ("sign out of all devices", S-09). */
export async function revokeAllAccountSessions(userId: string): Promise<void> {
  // Sessions and pending 2FA challenges are both authentication state; one
  // delete without the other would leave a half-finished login usable.
  await db.transaction(async (tx) => {
    await tx.delete(accountSessions).where(eq(accountSessions.userId, userId));
    await tx.delete(pendingTwoFactorChallenges).where(eq(pendingTwoFactorChallenges.userId, userId));
  });
  const store = await cookies();
  store.set(ACCOUNT_SESSION_COOKIE, "", cookieOptions(0));
}

export type AccountSessionSummary = {
  id: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  userAgent: string;
  current: boolean;
};

/** List a user's live sessions for the account security UI (S-09). */
export async function listAccountSessions(
  userId: string,
): Promise<AccountSessionSummary[]> {
  const store = await cookies();
  const token = store.get(ACCOUNT_SESSION_COOKIE)?.value;
  const currentHash = isOpaqueToken(token) ? hashOpaqueToken(token) : null;
  const rows = await db
    .select({
      id: accountSessions.id,
      tokenHash: accountSessions.tokenHash,
      createdAt: accountSessions.createdAt,
      lastUsedAt: accountSessions.lastUsedAt,
      expiresAt: accountSessions.expiresAt,
      userAgent: accountSessions.userAgent,
      userAgentCiphertext: accountSessions.userAgentCiphertext,
    })
    .from(accountSessions)
    .where(
      and(
        eq(accountSessions.userId, userId),
        gt(accountSessions.expiresAt, new Date()),
      ),
    );
  return rows.map(({ tokenHash, userAgent, userAgentCiphertext, ...rest }) => ({
    ...rest,
    userAgent: openSessionUserAgent({ id: rest.id, userAgent, userAgentCiphertext }),
    current: currentHash !== null && tokenHash === currentHash,
  }));
}
