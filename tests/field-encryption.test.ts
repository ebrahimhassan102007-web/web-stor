/**
 * S-27 unit tests: field-level AES-256-GCM, keyring, blind index, record and
 * identity sealing, and log redaction. No database is involved; the DB-backed
 * behaviour lives in field-encryption-db.test.ts.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  blindIndex,
  FieldCryptoError,
  fieldContext,
  isSealedField,
  normalizeForBlindIndex,
  openField,
  openJsonField,
  resolveFieldKeyring,
  sealField,
  sealJsonField,
  type FieldKeyring,
} from "../src/lib/security/field-crypto";
import { openDisplayName, openUserIdentity, sealUserIdentity } from "../src/lib/security/user-pii";
import {
  openDisputeDetails,
  openOrderShipping,
  openSellerContact,
  sealDisputeDetails,
  sealOrderShipping,
  sealSellerContact,
} from "../src/lib/security/record-pii";
import { redactSensitive, safeErrorForLog } from "../src/lib/log-safety";

const ENC_KEY_HEX = "11".repeat(32);
const ENC_KEY_B64 = Buffer.alloc(32, 0x22).toString("base64url");
const PREV_KEY_HEX = "33".repeat(32);
const BLIND_KEY_HEX = "44".repeat(32);

function keyring(overrides: Partial<Record<string, string>> = {}): FieldKeyring {
  return resolveFieldKeyring({
    NODE_ENV: "test",
    FIELD_ENCRYPTION_KEY: ENC_KEY_HEX,
    FIELD_ENCRYPTION_KEY_ID: "field-key-test-1",
    FIELD_BLIND_INDEX_KEY: BLIND_KEY_HEX,
    FIELD_BLIND_INDEX_KEY_ID: "blind-key-test-1",
    ...overrides,
  });
}

const CTX = fieldContext("users", "email", "7f3c2b1a-0000-4000-8000-000000000001");

const neverMatches = (value: unknown): value is { b: string } => value === undefined && false;

test("S-27: sealed values are versioned, authenticated and never contain the plaintext", () => {
  const ring = keyring();
  const plain = "buyer.private@example.test";
  const sealed = sealField(plain, CTX, ring);
  assert.ok(sealed.startsWith("ef1:field-key-test-1:"), "version and key id are visible");
  assert.equal(sealed.split(":").length, 5);
  assert.equal(sealed.includes(plain), false, "plaintext must not appear in the envelope");
  assert.equal(sealed.includes(Buffer.from(plain).toString("base64url")), false);
  assert.equal(isSealedField(sealed), true);
  assert.equal(openField(sealed, CTX, ring), plain);
});

test("S-27: every encryption uses a fresh random nonce, so equal plaintexts never match", () => {
  const ring = keyring();
  const first = sealField("same value", CTX, ring);
  const second = sealField("same value", CTX, ring);
  assert.notEqual(first, second);
  assert.notEqual(first.split(":")[2], second.split(":")[2], "IV must differ");
  assert.equal(openField(first, CTX, ring), "same value");
  assert.equal(openField(second, CTX, ring), "same value");
});

test("S-27: tampered, transplanted and malformed ciphertext is rejected with a generic error", () => {
  const ring = keyring();
  const sealed = sealField("tamper me", CTX, ring);
  const [version, kid, iv, body, tag] = sealed.split(":") as [string, string, string, string, string];

  const flip = (value: string) => {
    const bytes = Buffer.from(value, "base64url");
    bytes[0] = bytes[0]! ^ 0x01;
    return bytes.toString("base64url");
  };
  const tampered = [
    `${version}:${kid}:${iv}:${flip(body)}:${tag}`,
    `${version}:${kid}:${flip(iv)}:${body}:${tag}`,
    `${version}:${kid}:${iv}:${body}:${flip(tag)}`,
    `${version}:${kid}:${iv}:${body.slice(0, -2)}AA:${tag}`,
    `${version}:unknown-key:${iv}:${body}:${tag}`,
  ];
  for (const candidate of tampered) {
    assert.throws(() => openField(candidate, CTX, ring), (error: unknown) => {
      assert.ok(error instanceof FieldCryptoError);
      assert.equal(String(error.message).includes(body), false, "error must not echo ciphertext");
      return true;
    });
  }

  // Transplant: the same valid envelope under a different row or column fails.
  assert.throws(() => openField(sealed, fieldContext("users", "email", "7f3c2b1a-0000-4000-8000-000000000002"), ring));
  assert.throws(() => openField(sealed, fieldContext("users", "display_name", "7f3c2b1a-0000-4000-8000-000000000001"), ring));

  for (const junk of ["", "ef1:", "ef2:a:b:c:d", "plain text", "ef1:field-key-test-1:short:short:short"]) {
    assert.throws(() => openField(junk, CTX, ring), FieldCryptoError);
  }
  assert.equal(isSealedField("plain text"), false);
});

test("S-27: keys rotate without losing old data: previous keys open, new writes use the active key", () => {
  const oldRing = keyring({ FIELD_ENCRYPTION_KEY: PREV_KEY_HEX, FIELD_ENCRYPTION_KEY_ID: "field-key-old" });
  const sealedUnderOld = sealField("legacy secret", CTX, oldRing);
  assert.ok(sealedUnderOld.startsWith("ef1:field-key-old:"));

  const rotated = keyring({
    FIELD_ENCRYPTION_KEY: ENC_KEY_B64,
    FIELD_ENCRYPTION_KEY_ID: "field-key-new",
    FIELD_ENCRYPTION_PREVIOUS_KEYS: `field-key-old:${PREV_KEY_HEX}`,
  });
  assert.equal(openField(sealedUnderOld, CTX, rotated), "legacy secret");
  const fresh = sealField("new write", CTX, rotated);
  assert.ok(fresh.startsWith("ef1:field-key-new:"));
  assert.equal(openField(fresh, CTX, rotated), "new write");

  // Once the previous key is removed, old ciphertext fails closed.
  const withoutOld = keyring({ FIELD_ENCRYPTION_KEY: ENC_KEY_B64, FIELD_ENCRYPTION_KEY_ID: "field-key-new" });
  assert.throws(() => openField(sealedUnderOld, CTX, withoutOld), FieldCryptoError);
});

test("S-27: production fails closed and names only the missing variables, never their values", () => {
  const secretLooking = "ab".repeat(32);
  assert.throws(
    () => resolveFieldKeyring({ NODE_ENV: "production", FIELD_ENCRYPTION_KEY: secretLooking }),
    (error: unknown) => {
      assert.ok(error instanceof FieldCryptoError);
      assert.match(String(error.message), /FIELD_ENCRYPTION_KEY_ID/);
      assert.equal(String(error.message).includes(secretLooking), false);
      return true;
    },
  );
  assert.throws(
    () =>
      resolveFieldKeyring({
        NODE_ENV: "production",
        FIELD_ENCRYPTION_KEY: ENC_KEY_HEX,
        FIELD_ENCRYPTION_KEY_ID: "k1",
      }),
    /FIELD_BLIND_INDEX_KEY/,
  );
  assert.throws(
    () =>
      resolveFieldKeyring({
        NODE_ENV: "production",
        FIELD_ENCRYPTION_KEY: "not-a-key",
        FIELD_ENCRYPTION_KEY_ID: "k1",
        FIELD_BLIND_INDEX_KEY: BLIND_KEY_HEX,
        FIELD_BLIND_INDEX_KEY_ID: "b1",
      }),
    (error: unknown) => {
      assert.match(String(error instanceof Error ? error.message : ""), /FIELD_ENCRYPTION_KEY must encode/);
      assert.equal(String(error instanceof Error ? error.message : "").includes("not-a-key"), false);
      return true;
    },
  );
  assert.throws(
    () =>
      resolveFieldKeyring({
        NODE_ENV: "test",
        FIELD_ENCRYPTION_KEY: ENC_KEY_HEX,
        FIELD_ENCRYPTION_KEY_ID: "k1",
        FIELD_BLIND_INDEX_KEY: BLIND_KEY_HEX,
        FIELD_BLIND_INDEX_KEY_ID: "b1",
        FIELD_ENCRYPTION_PREVIOUS_KEYS: `k1:${PREV_KEY_HEX}`,
      }),
    /repeats a key id/,
  );
});

test("S-27: development uses a fixed, non-secret fallback that never reaches production", () => {
  const dev = resolveFieldKeyring({ NODE_ENV: "development" });
  assert.equal(dev.source, "development-fallback");
  const sealed = sealField("dev value", CTX, dev);
  assert.equal(openField(sealed, CTX, dev), "dev value");
  assert.throws(() => resolveFieldKeyring({ NODE_ENV: "production" }), FieldCryptoError);
});

test("S-27: encryption and blind-index keys are independent", () => {
  const same = { NODE_ENV: "test", FIELD_ENCRYPTION_KEY: ENC_KEY_HEX, FIELD_ENCRYPTION_KEY_ID: "k", FIELD_BLIND_INDEX_KEY: ENC_KEY_HEX, FIELD_BLIND_INDEX_KEY_ID: "b" };
  const ring = resolveFieldKeyring(same);
  // Keys are not required to differ at the keyring layer (tests may reuse them),
  // but the env validator refuses identical keys in production.
  assert.equal(ring.source, "env");
  const separate = keyring();
  const sealed = sealField("x", CTX, separate);
  void sealed;
  assert.notEqual(
    blindIndex("email", "a@example.test", separate),
    createHash("sha256").update("a@example.test").digest("hex"),
    "blind index is keyed, not a bare hash",
  );
  const withOtherBlindKey = keyring({ FIELD_BLIND_INDEX_KEY: PREV_KEY_HEX });
  assert.notEqual(
    blindIndex("email", "a@example.test", separate),
    blindIndex("email", "a@example.test", withOtherBlindKey),
    "a different blind key yields a different index",
  );
});

test("S-27: blind index is deterministic, normalized, kind-scoped and 64 hex characters", () => {
  const ring = keyring();
  const canonical = blindIndex("email", "Buyer@Example.TEST", ring);
  assert.match(canonical, /^[a-f0-9]{64}$/);
  assert.equal(blindIndex("email", "  buyer@example.test ", ring), canonical, "case and whitespace are normalized");
  assert.notEqual(blindIndex("email", "buyer@example.test", ring), blindIndex("email", "other@example.test", ring));
  assert.equal(normalizeForBlindIndex("phone", "+20 (100) 123-4567"), "+201001234567");
  assert.notEqual(blindIndex("email", "123", ring), blindIndex("phone", "123", ring), "kinds never collide");
  assert.throws(() => blindIndex("email", "   ", ring), FieldCryptoError);
});

test("S-27: sealing is bounded and refuses empty or oversized values", () => {
  const ring = keyring();
  assert.throws(() => sealField("", CTX, ring), FieldCryptoError);
  assert.throws(() => sealField("x".repeat(16_385), CTX, ring), FieldCryptoError);
  assert.throws(() => fieldContext("users; drop", "email", "1"), FieldCryptoError);
  assert.throws(() => fieldContext("users", "email", "bad id!"), FieldCryptoError);
});

test("S-27: JSON bundles round-trip and reject a wrong shape", () => {
  const ring = keyring();
  const sealed = sealJsonField({ a: "1" }, CTX, ring);
  assert.deepEqual(openJsonField(sealed, CTX, (v: unknown): v is { a: string } => typeof (v as { a?: unknown }).a === "string", ring), { a: "1" });
  assert.throws(() => openJsonField(sealed, CTX, neverMatches, ring), FieldCryptoError);
});

test("S-27: user identity is sealed on write and opened only for the owning row", () => {
  const ring = keyring();
  const userId = "7f3c2b1a-0000-4000-8000-0000000000aa";
  const values = sealUserIdentity(userId, { email: "  Owner@Example.TEST ", displayName: "Layla Ahmed" }, ring);
  assert.equal(values.email, null, "the legacy plaintext column is never written");
  assert.equal(values.displayName, "");
  const storedValues = [values.emailCiphertext, values.displayNameCiphertext, values.emailBlindIndex].filter(
    (value): value is string => typeof value === "string",
  );
  for (const stored of storedValues) {
    assert.equal(stored.includes("owner@example.test"), false);
    assert.equal(stored.includes("Layla"), false);
  }
  assert.equal(values.emailBlindIndex, blindIndex("email", "owner@example.test", ring));

  const row = { id: userId, email: null, emailCiphertext: values.emailCiphertext, displayName: "", displayNameCiphertext: values.displayNameCiphertext };
  assert.deepEqual(openUserIdentity(row, ring), { email: "owner@example.test", displayName: "Layla Ahmed" });
  assert.equal(openDisplayName(row, ring), "Layla Ahmed");

  // The same sealed values do not open for a different account id.
  assert.throws(() => openUserIdentity({ ...row, id: "7f3c2b1a-0000-4000-8000-0000000000bb" }, ring), FieldCryptoError);
});

test("S-27: legacy plaintext identity still opens and an empty display name is allowed", () => {
  const legacy = { id: "7f3c2b1a-0000-4000-8000-0000000000cc", email: "old@example.test", emailCiphertext: null, displayName: "Old Name", displayNameCiphertext: null };
  assert.deepEqual(openUserIdentity(legacy, keyring()), { email: "old@example.test", displayName: "Old Name" });
  const noName = sealUserIdentity(legacy.id, { email: "x@example.test", displayName: "" }, keyring());
  assert.equal(noName.displayNameCiphertext, null);
});

test("S-27: order shipping, seller contact and dispute narratives are sealed and bound to their row", () => {
  const ring = keyring();
  const orderId = "9a8b7c6d-0000-4000-8000-000000000001";
  const bundle = {
    customerName: "Omar Said",
    email: "OMAR@example.test",
    addressLine1: "12 Port Fouad St",
    addressLine2: "",
    city: "Port Said",
    postalCode: "42511",
    country: "EG",
  };
  const sealedOrder = sealOrderShipping(orderId, bundle, ring);
  for (const plaintextColumn of [sealedOrder.customerName, sealedOrder.email, sealedOrder.addressLine1, sealedOrder.city]) {
    assert.equal(plaintextColumn, "", "plaintext order columns are emptied");
  }
  assert.equal(sealedOrder.shippingCiphertext.includes("Omar"), false);
  assert.equal(sealedOrder.shippingCiphertext.includes("Port Fouad"), false);
  const opened = openOrderShipping({ id: orderId, shippingCiphertext: sealedOrder.shippingCiphertext, ...emptyOrderColumns() }, ring);
  assert.deepEqual(opened, { ...bundle, email: "omar@example.test" });

  // Transplanting the bundle onto another order id is rejected.
  assert.throws(() =>
    openOrderShipping({ id: "9a8b7c6d-0000-4000-8000-000000000002", shippingCiphertext: sealedOrder.shippingCiphertext, ...emptyOrderColumns() }, ring),
  );

  // Legacy rows without a bundle still read through the plaintext columns.
  assert.equal(openOrderShipping({ id: orderId, shippingCiphertext: null, ...bundleAsColumns(bundle) }, ring).city, "Port Said");

  const contact = sealSellerContact("5a5a5a5a-0000-4000-8000-000000000001", { phone: "+20 100 000 0000", businessRegistration: "CR-123" }, ring);
  assert.equal(contact.phone, "");
  assert.equal(contact.businessRegistration, "");
  assert.equal(contact.contactCiphertext!.includes("100"), false);
  assert.deepEqual(
    openSellerContact({ id: "5a5a5a5a-0000-4000-8000-000000000001", phone: "", businessRegistration: "", contactCiphertext: contact.contactCiphertext }, ring),
    { phone: "+20 100 000 0000", businessRegistration: "CR-123" },
  );

  const dispute = sealDisputeDetails("dd000000-0000-4000-8000-000000000001", "The code did not work for my account.", ring);
  assert.equal(dispute.details, "");
  assert.equal(
    openDisputeDetails({ id: "dd000000-0000-4000-8000-000000000001", details: dispute.details, detailsCiphertext: dispute.detailsCiphertext }, ring),
    "The code did not work for my account.",
  );
  assert.equal(sealDisputeDetails("dd000000-0000-4000-8000-000000000002", "", ring).detailsCiphertext, null);
});

function emptyOrderColumns() {
  return { customerName: "", email: "", addressLine1: "", addressLine2: "", city: "", postalCode: "", country: "" };
}

function bundleAsColumns(bundle: { customerName: string; email: string; addressLine1: string; addressLine2: string; city: string; postalCode: string; country: string }) {
  return { ...bundle };
}

test("S-27: log redaction removes emails, sealed envelopes and key-shaped runs", () => {
  const ring = keyring();
  const sealed = sealField("secret@example.test", CTX, ring);
  const line = `failed for secret@example.test with ${sealed} and key ${"c".repeat(64)} token ${"A".repeat(50)}`;
  const redacted = redactSensitive(line);
  assert.equal(redacted.includes("secret@example.test"), false);
  assert.equal(redacted.includes(sealed), false);
  assert.equal(redacted.includes("c".repeat(64)), false);
  assert.equal(redacted.includes("A".repeat(50)), false);
  assert.match(redacted, /\[email\]/);
  assert.match(redacted, /\[sealed\]/);
});

test("S-27: error logging keeps only the error name and a driver code", () => {
  const error = Object.assign(new Error("insert into users values ('a@example.test', 'Name') failed"), { code: "23505" });
  assert.deepEqual(safeErrorForLog(error), { name: "Error", code: "23505" });
  assert.equal(JSON.stringify(safeErrorForLog(error)).includes("example.test"), false);
});
