# S-27 — Field-level encryption, build hardening, and migration plan

Status: implemented on branch `arena/db487329-web-stor`. **Not applied to any
database.** Production schema and data are untouched.

## 1. Findings (before this change)

Plaintext personal data stored in the database:

| Table | Column(s) | Content |
|---|---|---|
| `users` | `email`, `display_name` | account identity |
| `orders` | `customer_name`, `email`, `address_line1`, `address_line2`, `city`, `postal_code`, `country` | buyer and delivery address |
| `seller_profiles` | `phone`, `business_registration` | seller contact |
| `order_disputes` | `details` | buyer's free-text account |
| `account_sessions` | `user_agent` | device string (low sensitivity) |
| `cart_items` | `input_value` | fulfilment target (copied to order items) |

Already hashed and kept hashed: passwords (scrypt), verification codes, reset
tokens, TOTP recovery codes, session tokens.

## 2. Fields protected in this change

Encrypted with randomized AES-256-GCM, authenticated to table, column and row id:

- `users.email` → `users.email_ciphertext`; `users.display_name` → `display_name_ciphertext`
- `orders` shipping bundle (name, email, address, city, postal code, country) → `orders.shipping_ciphertext`
- `seller_profiles` contact (phone, business registration) → `seller_profiles.contact_ciphertext`
- `order_disputes.details` → `details_ciphertext`

Blind index (HMAC-SHA256 under a separate key, for exact-match lookup only):

- `users.email_blind_index` (unique, `users_email_blind_index_idx`)

Schema CHECK constraints guarantee that a sealed row cannot keep plaintext in
the legacy column (`users_email_sealed_exclusive`, `orders_shipping_sealed`,
`seller_profiles_contact_sealed`, `order_disputes_details_sealed`,
`users_display_name_sealed`, `users_blind_index_pair`).

**Still plaintext (documented residual gaps, not silently skipped):**

- `cart_items.input_value` is copied into `order_items.input_value` and
  `delivery_info` by `src/lib/db/demo-order.ts` (lines ~230–231). Sealing it
  requires changes in `src/lib/db/cart-operations.ts`, `src/lib/cart.ts`,
  `src/lib/db/demo-order.ts`, and the order-item readers. It is the next item.
- `account_sessions.user_agent` (`src/lib/security/account-session.ts`,
  `two-factor.ts`). Low sensitivity; next item.
- `users.email` is still selected as the legacy fallback for rows that have not
  yet been upgraded. `openUserIdentity` uses the ciphertext whenever it exists.

## 3. Architecture

- `src/lib/security/field-crypto.ts` — envelope `ef1:<keyId>:<iv>:<ct>:<tag>`,
  AAD = `table | column | rowId`, a keyring with an active key plus previous keys
  for rotation, and a separate blind-index key. Fails closed in production when
  keys are missing. Development uses a deterministic, clearly labelled fallback
  (`evora-field-development`) that never runs in production.
- `src/lib/security/user-pii.ts` — user identity seal/open, `userEmailWhere`
  (blind-index match, plus legacy plaintext match only while the blind index is
  NULL), and `upgradeLegacyUserRow`.
- `src/lib/security/record-pii.ts` — orders, seller contact, disputes.
- `src/lib/security/user-identity-store.ts` (`server-only`) — login-time upgrade
  after a **verified password**.
- `src/lib/security/field-backfill.ts` — batched, idempotent, dry-runnable jobs.
- `scripts/encrypt-existing-data.ts` — operator CLI (`npm run encrypt:data`).

Ordering rule: inserts pre-generate the row UUID, because the id is bound into
the AAD and must exist before the row is sealed.

Conflicts: registration inserts with `onConflictDoNothing({ target:
users.emailBlindIndex })` and returns the neutral "existing" answer. The lookup
takes `FOR UPDATE`, and the reclaim update re-checks ownership inside the write.
The legacy `users_email_idx` cannot conflict because sealed rows have a NULL
plaintext email, and NULLs are distinct in a unique index.

Logs: `redactSensitive` (in `src/lib/log-safety.ts`) removes email addresses,
`ef1:` envelopes, and long key-shaped runs.

## 4. Javascript and build protections

- `productionBrowserSourceMaps: false` in `next.config.ts`. Verified: 0 `.map`
  files and 0 `sourceMappingURL` comments in `.next/static`.
- `compiler.removeConsole` in production, excluding `error` and `warn`, so
  operational error output is kept and debug output is removed.
- Client isolation is enforced by `tests/s27-build-hardening.test.ts`: no
  `"use client"` module reaches a `server-only` module through runtime imports.
  Type-only imports are erased and are allowed (`catalog.ts` is imported with
  `import type` by two client components).
- Built client chunks contain no server secret names, no `createCipheriv`, and
  no development key label.
- Minification is the Next.js production default (SWC). Verified by the build.

**Obfuscation evaluation.** Client JavaScript is inspectable by anyone with a
browser. Obfuscation only slows reading and does not protect a secret, so it is
not used as a control. The protection is that no secret ever reaches the client
bundle, which the tests check. Business logic that must not be trusted to the
browser (prices, fulfilment targets, ownership checks) stays server-side. We did
not add a code obfuscator because it would add runtime cost and break source
debugging without protecting any secret.

## 5. HTTP headers

- Per-request nonce CSP in `src/proxy.ts`. Verified by the existing header tests
  and the storefront, checkout, and auth tests.
- HSTS: `max-age=63072000; includeSubDomains`. **`preload` removed.** Preload is
  a one-way browser-list commitment that covers every subdomain, and it has not
  been verified for every host.

## 6. Environment variable NAMES (values never stored in Git)

Production now requires (validated by `src/lib/env.ts`):

- `FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY_ID`
- `FIELD_BLIND_INDEX_KEY`, `FIELD_BLIND_INDEX_KEY_ID`

Optional: `FIELD_ENCRYPTION_PREVIOUS_KEYS` (for rotation).

Operator migration CLI only:

- `ALLOW_REMOTE_MIGRATION=YES` (required for any non-local host)
- `ALLOW_PRODUCTION_MIGRATION=YES` and `CONFIRM_PRODUCTION_BACKUP=YES` (required for production writes)

`.env.example` lists the names with placeholder comments.

**Deployment risk:** the Preview or Production environment must have the four
`FIELD_*` variables before the new build starts, or startup validation fails.
This was not changed on Vercel. No real secret was created, stored, or rotated.

## 7. Migration plan

Migration `0012_field_level_encryption` is additive. Columns are added empty,
and no row is rewritten, deleted, or re-encrypted by the migration.

Steps (each on a **disposable** database only, until approved):

1. Take a verified backup of the target database.
2. Apply `0012` (`npm run db:migrate`). Confirm the 13-entry journal.
3. Set the `FIELD_*` variables in the target environment.
4. Dry run: `npm run encrypt:data -- --seal --dry-run`. Review the counts.
5. Seal: `npm run encrypt:data -- --seal --batch-size=500`. Re-run to confirm it
   is a no-op. Production needs `ALLOW_PRODUCTION_MIGRATION=YES` and
   `CONFIRM_PRODUCTION_BACKUP=YES`.
6. Reindex: `npm run encrypt:data -- --reindex`.
7. Verify: sample logins, a checkout, an order view, and a dispute view.
8. Only after verification, a later and separate change may drop the legacy
   plaintext columns. This change does not do it.

Rollback: the plaintext columns still exist and the application can read them.
Restore from the backup if sealing must be reversed. Rotation uses `--reseal`
with `FIELD_ENCRYPTION_PREVIOUS_KEYS` set.

**Nothing in this change has been run against Production or any shared
Supabase database.** Verification used only PGlite, an in-process disposable
database.

## 8. Test evidence

See the final report for the actual command results. Files:

- `tests/field-encryption.test.ts` — crypto, tamper, rotation, keyring, blind index, JSON, identity, records, log redaction.
- `tests/field-encryption-db.test.ts` — PGlite: migration 0012, registration sealing, transplant rejection, legacy login upgrade, reclaim, checkout, disputes, seller contact, CHECK constraints, backfill dry run and idempotence, reseal rotation, reindex, concurrent sealing race.
- `tests/s27-build-hardening.test.ts` — config, client isolation, built-output checks (skipped if no build).

## 9. Remaining risks

- Cart `input_value` and order-item fulfilment target are still plaintext (see §2).
- `account_sessions.user_agent` is still plaintext.
- Legacy plaintext columns still exist until a later, separately approved drop.
- Operators must set the `FIELD_*` keys before deploy; the key must be backed up.
  Losing the encryption key makes sealed data unrecoverable.
- Client JavaScript is inspectable (see §4).
- HSTS preload is intentionally off.
