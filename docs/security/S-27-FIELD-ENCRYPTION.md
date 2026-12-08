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
| `account_sessions` | `user_agent` | device string (sealed; see §2) |
| `cart_items` | `input_value` | delivery input, e.g. player ID or activation email |
| `order_items` | `delivery_info`, `fulfillment_target` | fulfilment copies of the delivery input |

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

### 2a. Migration 0013: fulfilment and session fields

Migration `0013_fulfilment_and_session_encryption` adds sealed columns and
exclusivity CHECKs for the remaining fields:

| Table | Plaintext column (legacy) | Sealed column | AAD (table.column, row id) | Written by | Read by (owner only) |
|---|---|---|---|---|---|
| `cart_items` | `input_value` | `input_value_ciphertext` | `cart_items.input_value`, `cartId-productId` | `addToCartLine` (`cart-operations.ts`) | `getCart` (`lib/cart.ts`), checkout (`demo-order.ts`) |
| `order_items` | `delivery_info` | `delivery_info_ciphertext` | `order_items.delivery_info`, `orderId-productId` | `recordDemoOrder` | account orders page |
| `order_items` | `fulfillment_target` | `fulfillment_target_ciphertext` | `order_items.fulfillment_target`, `orderId-productId` | `recordDemoOrder` | account orders page |
| `account_sessions` | `user_agent` | `user_agent_ciphertext` | `account_sessions.user_agent`, session id | `createAccountSession`, `verifyPendingTwoFactor` | `listAccountSessions` (session list) |

Decision on `account_sessions.user_agent`: **sealed**. A user agent with its
version and platform is device fingerprinting data, and it has no operational
need to be queryable in plaintext. The session id is generated before the insert
so it can be bound into the AAD.

Composite keys: `cart_items` and `order_items` have no UUID primary key that
AAD can use. The row id is `parentUuid-productId`. The `-` separator is used
because the field-crypto row-id charset is `[A-Za-z0-9-]`, so the `:` form is
not allowed. `lineRowId` in `record-pii.ts` is the only place that builds it.

Passwords stay hashed (scrypt). They are never encrypted.

### 2b. Remaining plaintext after 0013

- `users.email` and `users.display_name` plaintext columns still exist as the
  legacy fallback. `openUserIdentity` uses the ciphertext whenever it exists.
  The fallback is removed only in the later drop migration.
- Legacy rows created before 0013 keep plaintext until `encrypt:data --seal`
  converts them. New rows are sealed on write and have empty plaintext columns.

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

### Runtime smoke test (`SMOKE_DEPLOYMENT=1`) — database guard

The post-build smoke test writes one synthetic account, a session and a cart,
then deletes them. Before it opens any connection, `scripts/smoke-database-guard.ts`
enforces:

- `VERCEL_ENV=production` is refused outright.
- `CHECKOUT_MODE` must be exactly `disabled` (a demo checkout creates orders and
  wallet rows that cleanup cannot remove).
- `DATABASE_URL` must match one `host:port/database` entry in
  `SMOKE_DATABASE_ALLOWLIST` exactly (no wildcards, no credentials). Host is
  case-insensitive, the database name is exact.
- TLS is always verified (`rejectUnauthorized: true`). `sslmode=disable|allow|prefer`
  is refused. The previous `rejectUnauthorized: false` is removed.

The account is inserted through `sealUserIdentity` (no plaintext email or name).
Cleanup deletes by id inside one transaction, including only the cart ids named in
the run's own `evora_cart` cookies, then verifies that no listed table still
references the account. A failed cleanup is a failed run. `orders` and
`promo_redemptions` are guarded (they detach rather than block, so a row would
survive silently). Wallet rows are never deleted by the smoke run: a row there
blocks the account delete and the run fails.

Preview therefore needs, in addition to the `FIELD_*` keys:

- `SMOKE_DATABASE_ALLOWLIST` (names the approved target; value not recorded here)
- `CHECKOUT_MODE=disabled`

The run also fails if `security_threat_events`, `security_bans` or
`security_audit_log` gained rows during it. Those rows have no `user_id`, so
cleanup cannot remove them, and they are real security records in any shared
database. The run reports the change by count only and never deletes them.

Verified locally on PostgreSQL 16.16 (disposable database `evora_smoke_test`):

- TLS: with the local CA trusted, the guard's client connects over TLS. Without
  it, the connection is refused with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`.
- Runtime smoke (`npm run build`, postbuild, `CHECKOUT_MODE=disabled`): `ok: true`,
  no failures, cleanup `removed`, security rows `unchanged`. Row counts across 20
  tables were identical before and after the run (users, carts, cart items,
  sessions, two-factor and reset tokens, TOTP, audit, threat events, bans, orders,
  order items, wallet, promo, disputes, sellers, products).
- Refused before any write: `CHECKOUT_MODE=demo`, an allowlist mismatch,
  `VERCEL_ENV=production`, and an untrusted certificate.
- A deliberate negative run (origin not HTTPS, so the smoke's sign-in was rejected
  as forgery) failed with `security rows: CHANGED`. The two rows it created were
  removed from the local disposable database only.

## 7. Migration plan

Migrations `0012_field_level_encryption` and `0013_fulfilment_and_session_encryption`
are additive. Columns are added empty, and no row is rewritten, deleted, or
re-encrypted by either migration.

Journal timestamps (`when`):

- `0012`: `1796739496000` = 2026-12-08 14:18:16 UTC, the commit time of `c71f28d`
  (the first commit that recorded it). Earlier, it was a placeholder,
  `1795620004000`. No shared database had applied it, so changing it was safe.
  The repo convention is a real generation time in ms, increasing strictly.
  The `0008`–`0011` values are hand-spaced +1000 ms and are not real times. They
  are left as they are, because applied rows are matched by `when` and changing
  them would break existing deployments.
- `0013`: `1796741631461` = 2026-12-08 14:53:51 UTC, the generation time.

Rollback notes: both migrations are additive, so rolling back the app code
(which then writes plaintext) is safe. The sealed copies are then ignored, and
the plaintext columns are NULL for new rows. Rows written during the sealed
period would lose their data on a plaintext-only rollback, so take a backup
before the seal step, not only before the migration.

Steps (each on a **disposable** database only, until approved):

1. Take a verified backup of the target database.
2. Apply `0012` and `0013` (`npm run db:migrate`). Confirm the 14-entry journal.
3. Set the `FIELD_*` variables in the target environment.
4. Dry run: `npm run encrypt:data -- --seal --dry-run`. Review the counts.
5. Seal: `npm run encrypt:data -- --seal --batch-size=500`. This covers users,
   orders, seller profiles, disputes, cart input, order fulfilment and session
   user agents. Re-run to confirm it is a no-op. Production needs `ALLOW_PRODUCTION_MIGRATION=YES` and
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
- `tests/field-encryption-fulfilment-db.test.ts` — PGlite: migration 0013, cart input sealed on add and read by owner, AAD binding (no move between lines), checkout fulfilment sealing, tamper rejection, exclusivity CHECK, legacy backfill for cart/order/session, reseal rotation for composite keys, session user-agent binding.
- `tests/field-encryption-db.test.ts` — PGlite: migration 0012, registration sealing, transplant rejection, legacy login upgrade, reclaim, checkout, disputes, seller contact, CHECK constraints, backfill dry run and idempotence, reseal rotation, reindex, concurrent sealing race.
- `tests/s27-build-hardening.test.ts` — config, client isolation, built-output checks (skipped if no build).
- `tests/smoke-database-guard.test.ts` — smoke connection rules, checkout policy, security-row growth check, and a scan that no script disables certificate verification (no exceptions).
- `tests/smoke-db-cleanup.test.ts` — sealed smoke insert, cleanup isolation, RESTRICT rollback, order guard, malformed-id refusal (runs only against a disposable `_test` database).

## 9. Remaining risks

- Legacy plaintext columns still exist until a later, separately approved drop.
  Until then, the plaintext copies of pre-existing rows are readable by anyone
  with database access.
- Sealing is only as strong as key custody. Losing `FIELD_ENCRYPTION_KEY` makes
  sealed data unrecoverable, and leaking it exposes everything sealed under it.
- Operators must set the `FIELD_*` keys before deploy; the key must be backed up.
  Losing the encryption key makes sealed data unrecoverable.
- Client JavaScript is inspectable (see §4).
- HSTS preload is intentionally off.

- Preview currently lacks the four `FIELD_*` keys, `SMOKE_DATABASE_ALLOWLIST`, and an
  isolated database. Its `DATABASE_URL` is production-scoped and must not be reused.
- The app pool connects without `ssl` options; TLS for the application depends on the
  connection string. Verify this per environment before enabling it in production.
- `scripts/discover-database-host.ts` (operator tool) now verifies certificates on
  every probe. For an endpoint with a private CA, set `DATABASE_CA_FILE` to that CA's
  PEM file. It was not run against Supabase in this change, so its endpoint results
  are unverified.
