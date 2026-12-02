import assert from "node:assert/strict";
import test from "node:test";
import { createCsrfToken, isValidCsrfToken, verifyDoubleSubmitCsrf } from "../src/lib/security/csrf-token";
import { createRecoveryCodes, decryptTotpSecret, encryptTotpSecret, hashRecoveryCode, isTotpCounterFresh, matchingTotpCounter, totpCodeAt, verifyRecoveryCode } from "../src/lib/security/totp";

const key = "unit-test-auth-secret-material-at-least-32-bytes";

test("signed double-submit CSRF rejects missing, forged and mismatched values", () => {
  const token = createCsrfToken(key);
  assert.equal(isValidCsrfToken(token, key), true);
  assert.equal(verifyDoubleSubmitCsrf(undefined, token, key), false);
  assert.equal(verifyDoubleSubmitCsrf(token, null, key), false);
  assert.equal(verifyDoubleSubmitCsrf(token, `${token}x`, key), false);
  // Flip the last MAC hex digit to a value it is guaranteed not to be: writing
  // "0" unconditionally turns this into a coin flip (1-in-16 the token already
  // ends in 0, the strings match, and the assertion fails).
  const lastDigit = token.slice(-1);
  assert.equal(
    verifyDoubleSubmitCsrf(`${token.slice(0, -1)}${lastDigit === "0" ? "1" : "0"}`, token, key),
    false,
  );
  assert.equal(verifyDoubleSubmitCsrf(token, token, key), true);
  assert.equal(isValidCsrfToken(token, `${key}-wrong`), false);
});

test("TOTP has RFC 6238-compatible values and accepts a counter once only", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpCodeAt(secret, 1), "287082"); // t=59s / 30s
  const now = 59_000;
  const counter = matchingTotpCounter(secret, totpCodeAt(secret, 1), now);
  assert.equal(counter, 1);
  assert.equal(isTotpCounterFresh(counter, 0), true);
  assert.equal(isTotpCounterFresh(counter, 1), false, "persisted counter rejects replay");
  assert.equal(matchingTotpCounter(secret, "000000", now), null);
});

test("TOTP encryption authenticates ciphertext and key id; recovery codes are one-time candidates", () => {
  const oldKey = process.env.TOTP_ENCRYPTION_KEY;
  const oldId = process.env.TOTP_ENCRYPTION_KEY_ID;
  process.env.TOTP_ENCRYPTION_KEY = "11".repeat(32);
  process.env.TOTP_ENCRYPTION_KEY_ID = "wave2-test-key";
  try {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const envelope = encryptTotpSecret(secret);
    assert.equal(decryptTotpSecret(envelope), secret);
    // Tamper a *decoded* byte of the auth tag, not the last base64 character:
    // base64url padding bits can make a one-character edit decode to the same
    // bytes, which made this assertion flaky.
    const parts = envelope.split(".");
    const tag = parts[3]!;
    const flipped = `${tag[0] === "A" ? "B" : "A"}${tag.slice(1)}`;
    assert.throws(() => decryptTotpSecret([parts[0], parts[1], parts[2], flipped, parts[4]].join(".")));
    const cipher = parts[4]!;
    const flippedCipher = `${cipher[0] === "A" ? "B" : "A"}${cipher.slice(1)}`;
    assert.throws(() => decryptTotpSecret([parts[0], parts[1], parts[2], parts[3], flippedCipher].join(".")));
    process.env.TOTP_ENCRYPTION_KEY_ID = "rotated-key";
    assert.throws(() => decryptTotpSecret(envelope));
  } finally {
    if (oldKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY; else process.env.TOTP_ENCRYPTION_KEY = oldKey;
    if (oldId === undefined) delete process.env.TOTP_ENCRYPTION_KEY_ID; else process.env.TOTP_ENCRYPTION_KEY_ID = oldId;
  }
  const codes = createRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  const digest = hashRecoveryCode(codes[0]!, key);
  assert.equal(verifyRecoveryCode(codes[0]!, digest, key), true);
  assert.equal(verifyRecoveryCode(codes[0]!, digest, `${key}!`), false);
});
