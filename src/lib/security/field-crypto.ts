/**
 * Field-level encryption for personal data at rest (S-27).
 *
 * ## Primitives
 *
 *  - **Randomized encryption**: AES-256-GCM from `node:crypto`, a fresh random
 *    96-bit nonce for every call, 128-bit authentication tag. The stored value
 *    is a versioned, authenticated envelope:
 *
 *        ef1:<keyId>:<iv>:<ciphertext>:<tag>      (all parts base64url)
 *
 *  - **Binding**: the GCM additional authenticated data is
 *    `evora-field:v1|<table>.<column>|<rowId>`. A ciphertext copied onto another
 *    column or another row therefore fails authentication instead of decrypting
 *    to someone else's data.
 *
 *  - **Blind index**: `HMAC-SHA256(FIELD_BLIND_INDEX_KEY, kind|normalized)`,
 *    hex-encoded. It is deterministic on purpose, so exact-match lookups
 *    (login by email, guest order lookup) work without storing the plaintext.
 *    It uses its **own** key: a leaked encryption key cannot be used to confirm
 *    guesses against the index, and vice versa.
 *
 * ## Keys (environment variables, server only)
 *
 *  - `FIELD_ENCRYPTION_KEY` + `FIELD_ENCRYPTION_KEY_ID`: active 32-byte key.
 *  - `FIELD_ENCRYPTION_PREVIOUS_KEYS`: optional decrypt-only keys for rotation,
 *    formatted `id1:key1,id2:key2`. Old ciphertext keeps opening until it is
 *    re-sealed by the backfill/rotation job.
 *  - `FIELD_BLIND_INDEX_KEY` + `FIELD_BLIND_INDEX_KEY_ID`: 32-byte HMAC key.
 *
 * Keys are never logged, never returned to a caller, and never reach client
 * code: this module is only imported by server modules. Production fails closed
 * when the keys are missing. Development and tests derive fixed, public,
 * obviously non-secret keys so the suite is reproducible.
 *
 * ## Rotation
 *
 *  1. Move the current key into `FIELD_ENCRYPTION_PREVIOUS_KEYS`.
 *  2. Set the new key and its id.
 *  3. Run the re-seal job (`scripts/encrypt-existing-data.ts --reseal`) until it
 *     reports zero rows on the old key id, then remove the previous key.
 *
 * Blind-index key rotation changes every stored index, so it needs a full
 * reindex, which the same script performs. It is not done in place.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";

export type FieldEnvLike = Record<string, string | undefined>;

export const FIELD_ENVELOPE_PREFIX = "ef1";
export const FIELD_MAX_PLAINTEXT_BYTES = 16_384;
const FIELD_AAD_PREFIX = "evora-field:v1|";
const BLIND_PREFIX = "evora-blind:v1|";
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const KEY_SHAPE = /^(?:[a-fA-F0-9]{64}|[A-Za-z0-9_-]{43})$/;
const ENVELOPE_PATTERN = /^ef1:([A-Za-z0-9._-]{1,64}):([A-Za-z0-9_-]{16}):([A-Za-z0-9_-]+):([A-Za-z0-9_-]{22})$/;

/** Generic failure. Never carries plaintext, ciphertext or key material. */
export class FieldCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FieldCryptoError";
  }
}

export type FieldKeyring = {
  readonly activeKeyId: string;
  readonly keys: ReadonlyMap<string, Buffer>;
  readonly blindIndexKeyId: string;
  readonly blindIndexKey: Buffer;
  readonly source: "env" | "development-fallback";
};

function decodeKey(encoded: string): Buffer | null {
  if (!KEY_SHAPE.test(encoded)) return null;
  const key = /^[a-fA-F0-9]{64}$/.test(encoded)
    ? Buffer.from(encoded, "hex")
    : Buffer.from(encoded, "base64url");
  return key.length === 32 ? key : null;
}

function devFallback(label: string): Buffer {
  return createHash("sha512").update(`evora-field-development:${label}:v1`).digest().subarray(0, 32);
}

/**
 * Parse the keyring from the environment.
 *
 * Throws with **variable names only** (never values) when production is
 * misconfigured, so a boot or request fails closed instead of writing data with
 * a placeholder key.
 */
export function resolveFieldKeyring(env: FieldEnvLike = process.env): FieldKeyring {
  const isProduction = env.NODE_ENV === "production";
  const encKey = env.FIELD_ENCRYPTION_KEY?.trim() ?? "";
  const encId = env.FIELD_ENCRYPTION_KEY_ID?.trim() ?? "";
  const blindKey = env.FIELD_BLIND_INDEX_KEY?.trim() ?? "";
  const blindId = env.FIELD_BLIND_INDEX_KEY_ID?.trim() ?? "";
  const previous = env.FIELD_ENCRYPTION_PREVIOUS_KEYS?.trim() ?? "";

  if (isProduction && (!encKey || !encId)) {
    throw new FieldCryptoError(
      "FIELD_ENCRYPTION_KEY and FIELD_ENCRYPTION_KEY_ID are required in production",
    );
  }
  if (isProduction && (!blindKey || !blindId)) {
    throw new FieldCryptoError(
      "FIELD_BLIND_INDEX_KEY and FIELD_BLIND_INDEX_KEY_ID are required in production",
    );
  }

  if (!encKey && !isProduction && !encId && !blindKey && !blindId) {
    const keys = new Map<string, Buffer>([["field-dev-local", devFallback("encryption")]]);
    return {
      activeKeyId: "field-dev-local",
      keys,
      blindIndexKeyId: "field-dev-blind",
      blindIndexKey: devFallback("blind-index"),
      source: "development-fallback",
    };
  }

  const activeKey = encKey ? decodeKey(encKey) : null;
  if (!activeKey) throw new FieldCryptoError("FIELD_ENCRYPTION_KEY must encode exactly 32 bytes as hex or base64url");
  if (!KEY_ID_PATTERN.test(encId)) throw new FieldCryptoError("FIELD_ENCRYPTION_KEY_ID is invalid");
  const blindIndexKey = blindKey ? decodeKey(blindKey) : null;
  if (!blindIndexKey) throw new FieldCryptoError("FIELD_BLIND_INDEX_KEY must encode exactly 32 bytes as hex or base64url");
  if (!KEY_ID_PATTERN.test(blindId)) throw new FieldCryptoError("FIELD_BLIND_INDEX_KEY_ID is invalid");

  const keys = new Map<string, Buffer>([[encId, activeKey]]);
  if (previous) {
    for (const entry of previous.split(",")) {
      const separator = entry.indexOf(":");
      const id = entry.slice(0, separator).trim();
      const key = separator > 0 ? decodeKey(entry.slice(separator + 1).trim()) : null;
      if (!KEY_ID_PATTERN.test(id) || !key) {
        throw new FieldCryptoError("FIELD_ENCRYPTION_PREVIOUS_KEYS must be a list of id:key pairs with 32-byte keys");
      }
      if (keys.has(id)) throw new FieldCryptoError("FIELD_ENCRYPTION_PREVIOUS_KEYS repeats a key id");
      keys.set(id, key);
    }
  }

  return { activeKeyId: encId, keys, blindIndexKeyId: blindId, blindIndexKey, source: "env" };
}

let cached: { signature: string; keyring: FieldKeyring } | null = null;

/** Keyring for the current process environment, parsed once per configuration. */
export function currentFieldKeyring(env: FieldEnvLike = process.env): FieldKeyring {
  const signature = [
    env.NODE_ENV ?? "",
    env.FIELD_ENCRYPTION_KEY ?? "",
    env.FIELD_ENCRYPTION_KEY_ID ?? "",
    env.FIELD_ENCRYPTION_PREVIOUS_KEYS ?? "",
    env.FIELD_BLIND_INDEX_KEY ?? "",
    env.FIELD_BLIND_INDEX_KEY_ID ?? "",
  ].join("\u0000");
  if (cached && cached.signature === signature) return cached.keyring;
  const keyring = resolveFieldKeyring(env);
  cached = { signature, keyring };
  return keyring;
}

/** Test helper: forget the cached keyring after changing the environment. */
export function resetFieldKeyringCache(): void {
  cached = null;
}

/**
 * The record context bound into the GCM tag. `rowId` must be stable for the
 * life of the row. Generate ids in application code before inserting.
 */
export function fieldContext(table: string, column: string, rowId: string): string {
  if (!/^[a-z_]{1,64}$/.test(table) || !/^[a-z_]{1,64}$/.test(column)) {
    throw new FieldCryptoError("Invalid field context");
  }
  if (!/^[A-Za-z0-9-]{1,64}$/.test(rowId)) throw new FieldCryptoError("Invalid field context");
  return `${table}.${column}|${rowId}`;
}

/** Encrypt one string field with a fresh random nonce. */
export function sealField(plaintext: string, context: string, keyring: FieldKeyring = currentFieldKeyring()): string {
  if (typeof plaintext !== "string" || plaintext.length === 0) throw new FieldCryptoError("Empty field value");
  const bytes = Buffer.from(plaintext, "utf8");
  if (bytes.length > FIELD_MAX_PLAINTEXT_BYTES) throw new FieldCryptoError("Field value too large");
  const key = keyring.keys.get(keyring.activeKeyId);
  if (!key) throw new FieldCryptoError("Active field key is unavailable");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(`${FIELD_AAD_PREFIX}${context}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    FIELD_ENVELOPE_PREFIX,
    keyring.activeKeyId,
    iv.toString("base64url"),
    ciphertext.toString("base64url"),
    tag.toString("base64url"),
  ].join(":");
}

/**
 * Decrypt and authenticate one field. Any failure (malformed envelope, unknown
 * key id, wrong context, tampering) throws the same generic error.
 */
export function openField(sealed: string, context: string, keyring: FieldKeyring = currentFieldKeyring()): string {
  const match = typeof sealed === "string" ? ENVELOPE_PATTERN.exec(sealed) : null;
  if (!match) throw new FieldCryptoError("Sealed field is malformed");
  const [, keyId, ivPart, ctPart, tagPart] = match;
  const key = keyring.keys.get(keyId!);
  if (!key) throw new FieldCryptoError("Sealed field key is unavailable");
  const iv = Buffer.from(ivPart!, "base64url");
  const ciphertext = Buffer.from(ctPart!, "base64url");
  const tag = Buffer.from(tagPart!, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 1 || ciphertext.length > FIELD_MAX_PLAINTEXT_BYTES) {
    throw new FieldCryptoError("Sealed field is malformed");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(`${FIELD_AAD_PREFIX}${context}`, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new FieldCryptoError("Sealed field failed authentication");
  }
}

/** Seal a JSON-serialisable bundle (used for multi-field records). */
export function sealJsonField(value: unknown, context: string, keyring?: FieldKeyring): string {
  return sealField(JSON.stringify(value), context, keyring);
}

/** Open a JSON bundle. The caller supplies the shape check. */
export function openJsonField<T>(
  sealed: string,
  context: string,
  isShape: (value: unknown) => value is T,
  keyring?: FieldKeyring,
): T {
  const parsed: unknown = JSON.parse(openField(sealed, context, keyring));
  if (!isShape(parsed)) throw new FieldCryptoError("Sealed bundle has an unexpected shape");
  return parsed;
}

export function isSealedField(value: unknown): value is string {
  return typeof value === "string" && ENVELOPE_PATTERN.test(value);
}

export type BlindIndexKind = "email" | "phone";

/** Canonical form used for blind indexes. Keep in sync with the write path. */
export function normalizeForBlindIndex(kind: BlindIndexKind, value: string): string {
  const trimmed = value.trim();
  if (kind === "email") return trimmed.toLowerCase();
  return trimmed.replace(/[\s()-]/g, "");
}

/** Deterministic exact-match index. Returns 64 lowercase hex characters. */
export function blindIndex(kind: BlindIndexKind, value: string, keyring: FieldKeyring = currentFieldKeyring()): string {
  const normalized = normalizeForBlindIndex(kind, value);
  if (!normalized || normalized.length > 320) throw new FieldCryptoError("Invalid blind index input");
  return createHmac("sha256", keyring.blindIndexKey)
    .update(`${BLIND_PREFIX}${kind}|${normalized}`, "utf8")
    .digest("hex");
}
