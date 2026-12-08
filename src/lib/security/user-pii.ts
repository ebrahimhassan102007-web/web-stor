/**
 * Sealed identity for `users` rows (S-27).
 *
 * Every write of `email` or `displayName` goes through `sealUserIdentity`, and
 * every read of them goes through `openUserIdentity`. Legacy rows (written
 * before S-27, still holding plaintext) keep working: the lookup matches either
 * the blind index or, for rows that have no index yet, the legacy plaintext
 * column. The backfill job removes that legacy path once no plaintext remains.
 *
 * Keep this module free of `server-only` so the test suite can exercise the
 * real logic. It handles personal data and must never be imported by a client
 * component.
 */
import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { users } from "@/lib/db/schema";
import {
  blindIndex,
  currentFieldKeyring,
  fieldContext,
  normalizeForBlindIndex,
  openField,
  sealField,
  type FieldKeyring,
} from "@/lib/security/field-crypto";

export const USER_EMAIL_COLUMN = "email";
export const USER_DISPLAY_NAME_COLUMN = "display_name";

/** The minimal row shape needed to open a user's identity. */
export type SealedUserRow = {
  id: string;
  email: string | null;
  emailCiphertext: string | null;
  displayName: string;
  displayNameCiphertext: string | null;
};

export type PlainUserIdentity = { email: string; displayName: string };

export type UserDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Seal one pre-S-27 row after its owner proved the password (or Google proved
 * the address). The `WHERE` re-checks that the row is still legacy and still
 * holds the same address, so a row migrated concurrently is never rewritten.
 * Returns `true` when this call performed the upgrade.
 */
export async function upgradeLegacyUserRow(
  database: UserDatabase,
  input: { id: string; email: string; displayName: string },
  keyring: FieldKeyring = currentFieldKeyring(),
): Promise<boolean> {
  const email = normalizeForBlindIndex("email", input.email);
  const updated = await database
    .update(users)
    .set(legacyUpgradeValues(input.id, email, input.displayName, keyring))
    .where(and(eq(users.id, input.id), isNull(users.emailBlindIndex), eq(users.email, email)))
    .returning({ id: users.id });
  return updated.length === 1;
}

/**
 * WHERE clause matching one user by email, for both sealed and legacy rows.
 *
 *  - sealed rows match on the blind index;
 *  - legacy rows (no blind index yet) match on the legacy plaintext column.
 *
 * Callers must pass the email in its canonical (trimmed, lowercase) form.
 */
export function userEmailWhere(email: string, keyring: FieldKeyring = currentFieldKeyring()): SQL {
  const index = blindIndex("email", normalizeForBlindIndex("email", email), keyring);
  return or(
    eq(users.emailBlindIndex, index),
    and(isNull(users.emailBlindIndex), eq(users.email, normalizeForBlindIndex("email", email))),
  )!;
}

/** Column values for an insert or update that stores a user's identity sealed. */
export function sealUserIdentity(
  userId: string,
  identity: PlainUserIdentity,
  keyring: FieldKeyring = currentFieldKeyring(),
): {
  email: null;
  emailCiphertext: string;
  emailBlindIndex: string;
  displayName: "";
  displayNameCiphertext: string | null;
} {
  const email = normalizeForBlindIndex("email", identity.email);
  return {
    // The legacy plaintext column is left empty for every sealed row.
    email: null,
    emailCiphertext: sealField(email, fieldContext("users", USER_EMAIL_COLUMN, userId), keyring),
    emailBlindIndex: blindIndex("email", email, keyring),
    ...sealDisplayName(userId, identity.displayName, keyring),
  };
}

/**
 * Column values that store only a display name sealed. An empty name cannot be
 * sealed (the envelope needs at least one byte), so it stays as the empty
 * legacy value, which carries no personal data.
 */
export function sealDisplayName(
  userId: string,
  displayName: string,
  keyring: FieldKeyring = currentFieldKeyring(),
): { displayName: ""; displayNameCiphertext: string | null } {
  return {
    displayName: "",
    displayNameCiphertext: displayName
      ? sealField(displayName, fieldContext("users", USER_DISPLAY_NAME_COLUMN, userId), keyring)
      : null,
  };
}

/** Plaintext display name for an authorised server-side use. */
export function openDisplayName(
  row: Pick<SealedUserRow, "id" | "displayName" | "displayNameCiphertext">,
  keyring: FieldKeyring = currentFieldKeyring(),
): string {
  return row.displayNameCiphertext
    ? openField(row.displayNameCiphertext, fieldContext("users", USER_DISPLAY_NAME_COLUMN, row.id), keyring)
    : row.displayName;
}

/**
 * Column values that upgrade one legacy row to sealed storage. Used when the
 * owner proves control of the address (password login, verified registration)
 * so it can be migrated without a separate data job.
 */
export function legacyUpgradeValues(
  userId: string,
  email: string,
  displayName: string,
  keyring: FieldKeyring = currentFieldKeyring(),
) {
  return sealUserIdentity(userId, { email, displayName }, keyring);
}

/**
 * Recover plaintext identity for an authorised, server-side use. Throws when a
 * sealed value cannot be authenticated. Callers must not swallow the error and
 * fall back to anything that reveals data.
 */
export function openUserIdentity(row: SealedUserRow, keyring: FieldKeyring = currentFieldKeyring()): PlainUserIdentity {
  const email = row.emailCiphertext
    ? openField(row.emailCiphertext, fieldContext("users", USER_EMAIL_COLUMN, row.id), keyring)
    : (row.email ?? "");
  return { email, displayName: openDisplayName(row, keyring) };
}
