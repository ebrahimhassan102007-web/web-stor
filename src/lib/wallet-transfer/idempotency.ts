import { createHmac } from "node:crypto";

/**
 * Idempotency for transfer-request creation.
 *
 * The raw client key is never stored: a keyed digest, scoped to the
 * authenticated user, becomes the unique column value. Two different users
 * submitting the same client key therefore cannot collide, and a replay of
 * the same submission maps onto the same stored row (unique index → the
 * insert conflicts → the handler returns the original order instead of a
 * second one).
 *
 * Must mirror the checkout rule: bounded, printable, no whitespace.
 */
const CLIENT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,63}$/;

export function isClientIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && CLIENT_KEY_RE.test(value);
}

/** Store only a keyed digest, scoped to the authenticated account. */
export function scopedTransferIdempotencyDigest(
  scope: string,
  clientKey: string,
  secret: string,
): string {
  if (!scope || scope.length > 128 || !isClientIdempotencyKey(clientKey) || secret.length < 32) {
    throw new Error("Invalid transfer idempotency input");
  }
  return createHmac("sha256", secret)
    .update(`evora-wallet-transfer-idempotency\0${scope}\0${clientKey}`)
    .digest("hex");
}
