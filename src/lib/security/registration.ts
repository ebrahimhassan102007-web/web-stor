/**
 * Email registration claim (S-01 follow-up — pre-auth account takeover).
 *
 * Attack: an attacker registers `victim@example.com` with a password they
 * control. The row exists but is unverified. The victim then registers with
 * the same address; a plain `ON CONFLICT DO NOTHING` keeps the **attacker's**
 * password hash, so as soon as the victim completes the emailed six-digit
 * code, the attacker's password becomes an active credential on a now-verified
 * account. The same squat also blocks `/forgot-password`, which only issues a
 * reset for verified addresses.
 *
 * Rule implemented here: an **unverified, non-Google** row is not yet owned by
 * anybody. A later registration for that address may claim it — atomically
 * replacing the password hash, the display name and the pending verification
 * code — as long as the previous code is outside its 60-second resend
 * cooldown. A verified row, or one linked to a Google identity, is never
 * touched: those accounts are owned, and registering over them stays a silent
 * `202` so the response cannot be used to enumerate accounts.
 *
 * No `server-only` marker and no database singleton: the caller passes its
 * database so the whole claim is provable on PGlite in the test suite.
 */
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { sealUserIdentity, userEmailWhere } from "@/lib/security/user-pii";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { accountSessions, emailVerificationCodes, users } from "@/lib/db/schema";
import { EMAIL_RESEND_COOLDOWN_MS } from "@/lib/security/email-code-policy";
import {
  createSellerApplication,
  updatePendingSellerApplication,
  type SellerStoreDatabase,
} from "@/lib/marketplace/seller-store";
import type { SellerApplyInput } from "@/lib/marketplace/seller-validation";

export type RegistrationDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

export type RegistrationOutcome =
  /** A brand-new account row was created. */
  | { status: "created"; userId: string }
  /** An unverified row for this address was re-claimed by this request. */
  | { status: "reclaimed"; userId: string }
  /** The address already belongs to a verified or Google-linked account. */
  | { status: "existing" }
  /** Unverified, but a code was issued moments ago; nothing was changed. */
  | { status: "cooldown" }
  /** The requested store slug is already used by another seller. */
  | { status: "slug-taken" }
  /** The requested store slug is reserved by the platform. */
  | { status: "slug-reserved" };

export type RegistrationInput = {
  displayName: string;
  email: string;
  passwordHash: string;
  role: "customer" | "seller";
  /** Merchant signup details; customer signups send nothing here. */
  application?: SellerApplyInput;
  now?: Date;
};

/** Attach (or refresh) the merchant application inside the same transaction. */
async function applyMerchantProfile(
  tx: SellerStoreDatabase,
  userId: string,
  application: SellerApplyInput,
  now: Date,
): Promise<"ok" | "slug-taken" | "slug-reserved"> {
  const existing = await tx
    .select({ id: schema.sellerProfiles.id, status: schema.sellerProfiles.status })
    .from(schema.sellerProfiles)
    .where(eq(schema.sellerProfiles.userId, userId))
    .limit(1);

  if (existing[0]) {
    // Only an application that has never been decided may be refreshed. An
    // approved/suspended/rejected profile is an owner decision and stays put.
    if (existing[0].status !== "pending") return "ok";
    const updated = await updatePendingSellerApplication(tx, {
      sellerId: existing[0].id,
      application,
      now,
    });
    if (!updated.ok) return updated.error === "SLUG_RESERVED" ? "slug-reserved" : "slug-taken";
    return "ok";
  }

  const created = await createSellerApplication(tx, { userId, application, source: "signup", now });
  if (created.ok) return "ok";
  if (created.error === "SLUG_RESERVED") return "slug-reserved";
  // ALREADY_REGISTERED here means a concurrent request created the profile;
  // the account is still consistent, so it is not a failure of this signup.
  if (created.error === "ALREADY_REGISTERED") return "ok";
  return "slug-taken";
}

/**
 * Create or claim the account for one email registration.
 *
 * Everything happens in one transaction, and the user row is locked with
 * `FOR UPDATE` before any decision, so two concurrent registrations for the
 * same address cannot both claim it.
 */
export async function registerEmailAccount(
  database: RegistrationDatabase,
  input: RegistrationInput,
): Promise<RegistrationOutcome> {
  const now = input.now ?? new Date();

  return database.transaction(async (tx): Promise<RegistrationOutcome> => {
    const [existing] = await tx
      .select({
        id: users.id,
        emailVerifiedAt: users.emailVerifiedAt,
        googleSub: users.googleSub,
        role: users.role,
      })
      .from(users)
      .where(userEmailWhere(input.email))
      .for("update")
      .limit(1);

    if (!existing) {
      // The id is chosen here, not by the database, because it is bound into
      // the sealed email and display name (AAD). It must exist before the row.
      const userId = randomUUID();
      const [created] = await tx
        .insert(users)
        .values({
          id: userId,
          ...sealUserIdentity(userId, { email: input.email, displayName: input.displayName }),
          passwordHash: input.passwordHash,
          role: input.role,
        })
        .onConflictDoNothing({ target: users.emailBlindIndex })
        .returning({ id: users.id });
      // A concurrent request inserted the same address first: answer exactly
      // like the "already exists" branch, revealing nothing.
      if (!created) return { status: "existing" };

      if (input.application) {
        const applied = await applyMerchantProfile(tx, created.id, input.application, now);
        if (applied !== "ok") {
          // Roll the account back rather than leaving a half-created merchant.
          throw new Error(applied === "slug-reserved" ? "SELLER_SLUG_RESERVED" : "SELLER_SLUG_TAKEN");
        }
      }
      return { status: "created", userId: created.id };
    }

    // A verified account, or one tied to a Google identity, is owned. Never
    // rotate its credentials from an unauthenticated registration.
    if (existing.emailVerifiedAt !== null || existing.googleSub !== null) {
      return { status: "existing" };
    }

    const [pendingCode] = await tx
      .select({ sentAt: emailVerificationCodes.sentAt })
      .from(emailVerificationCodes)
      .where(eq(emailVerificationCodes.userId, existing.id))
      .for("update")
      .limit(1);

    // Inside the cooldown a freshly issued code is still in flight. Changing
    // the password now would invalidate a legitimate visitor's own code, so
    // the claim waits instead.
    if (pendingCode && now.getTime() - pendingCode.sentAt.getTime() < EMAIL_RESEND_COOLDOWN_MS) {
      return { status: "cooldown" };
    }

    const [reclaimed] = await tx
      .update(users)
      .set({
        passwordHash: input.passwordHash,
        ...sealUserIdentity(existing.id, { email: input.email, displayName: input.displayName }),
        role: input.role,
        updatedAt: now,
      })
      // Re-check ownership inside the write, so a verification that landed
      // while this request was in flight still wins.
      .where(and(eq(users.id, existing.id), isNull(users.emailVerifiedAt), isNull(users.googleSub)))
      .returning({ id: users.id });
    if (!reclaimed) return { status: "existing" };

    // The previous registrant's code (and any session it may somehow have
    // produced) must not survive the ownership change.
    await tx.delete(emailVerificationCodes).where(eq(emailVerificationCodes.userId, reclaimed.id));
    await tx.delete(accountSessions).where(eq(accountSessions.userId, reclaimed.id));

    if (input.application) {
      const applied = await applyMerchantProfile(tx, reclaimed.id, input.application, now);
      if (applied !== "ok") {
        // The claim is worthless if the storefront cannot be attached: undo
        // the whole thing so the account keeps its previous state.
        throw new Error(applied === "slug-reserved" ? "SELLER_SLUG_RESERVED" : "SELLER_SLUG_TAKEN");
      }
    }

    return { status: "reclaimed", userId: reclaimed.id };
  });
}
