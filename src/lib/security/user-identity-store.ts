import "server-only";
import { db } from "@/lib/db";
import { upgradeLegacyUserRow } from "@/lib/security/user-pii";

/**
 * Login-time upgrade of one legacy (pre-S-27) account row. Called only after
 * the password verified, so the caller is the owner. A failure is non-fatal:
 * the account keeps working on the legacy path until a later attempt.
 */
export async function upgradeLegacyUserIdentity(input: {
  id: string;
  email: string;
  displayName: string;
}): Promise<boolean> {
  return upgradeLegacyUserRow(db, input);
}
