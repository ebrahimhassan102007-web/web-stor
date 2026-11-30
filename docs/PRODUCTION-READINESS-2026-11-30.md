# Production readiness review — 2026-11-30

Status: **NOT READY for production promotion**. This is a scoped review, not proof that every route or security control is safe. No production database was accessed or changed.

## Deployment evidence

- Deployment `dpl_DT3yo2W2mCiDjXLGwSb9EMkB4ajt`, commit `e1df3a6`, preview: `ERROR`, `BUILD_FAILED`, `Resource provisioning failed`; `integrations.status=error`, and the deployment event list was empty. The underlying provider, quota or exact resource error is **unknown**. No evidence supports claiming a specific root cause.
- Production deployment `dpl_72eQhwSrGrskmJXMCFPMA17MWMun` of the same commit is `READY` but `STAGED`, not promoted. The promoted deployment `dpl_9zZ5BGE43CB6m622N215m4yAjuak` points to the older commit `1688047` and the `web-stor-rho.vercel.app` domain. READY means build success, not a successful runtime smoke test.
- Effective nodeVersion in the deployment is `22.x`, as set by `engines.node` and CI, though the project setting reports `24.x`. The connector does not expose a Node-version project update; it was not changed. Install `npm ci --include=dev`, build `npm run build`, Next.js framework and default root/output were reported. Neither deployment proves database readiness.
- Vercel project has SSO protection for deployments except custom domains. The listed production domain is `web-stor-rho.vercel.app`; HTTP access was not tested from this network. No domain or protection setting was changed.
- Failed preview environment only listed integrated database variables, not required app secrets or APP_ORIGIN. Production deployment's captured variable names lacked `WALLET_TOPUP_WEBHOOK_SECRET`, `TOTP_ENCRYPTION_KEY`, `TOTP_ENCRYPTION_KEY_ID`, `FULFILLMENT_ENCRYPTION_KEY`, `FULFILLMENT_ENCRYPTION_KEY_ID`, `VAULT_MASTER_KEY`, `VAULT_MASTER_KEY_ID`. Names, not values, were inspected; current values, secret strength, database identity and migrations are unverified. Preview must use a disposable, isolated DB and independent secrets, not production data.
- Provisioning diagnosis requires Vercel/Neon integration details not exposed by the connector. Do not disconnect resources, delete databases, or promote unverified deployments. Escalate deployment ID to Vercel support. 

## Confirmed code fixes

- High/business logic: unpublished seller products could still appear in catalogues, be added to carts and be purchased from an existing cart. Public product queries and category counts now filter `isActive`; cart add and checkout recheck it under product row lock. Existing cart lines can still be removed. `tests/listing-availability.test.ts` checks add, unpublish, and checkout using PGlite; it does not replace real concurrent PostgreSQL/browser tests.
- Medium/configuration: startup origin validation accepted credential/query/fragment URLs inconsistent with the stricter CSRF/OAuth checks. Invalid origins now fail startup. HTTP localhost remains permitted by the existing production-build test policy; actual CSRF/OAuth production validation requires HTTPS.
- Low/SEO: sitemap was statically generated during a build with no APP_ORIGIN and could bake in relative URLs. It is now dynamic, DB-free, and uses the runtime origin.
- Test reliability: GitHub run `46527588308` failed PostgreSQL test step because a CSRF tamper test replaced a random final character with `0` even when already `0`; the test now always changes it. This was a flaky assertion, not evidence of a CSRF bypass.

## Database, checkout, security and API observations

- `src/lib/db/config.ts` rejects absent/malformed/non-Postgres URLs; `src/lib/db/index.ts` lazily creates a pg pool (max 10 per process), without startup migrations. Review aggregate pool use at serverless scale. Schema history `0000`–`0010` must be checked against the actual target; no target schema or backup was inspected.
- `src/lib/db/demo-order.ts` locks the cart, product and wallet rows, calculates totals from database prices, and uses unique idempotency keys and transactional stock/ledger changes. It does not validate a real external payment. `src/app/api/webhooks/wallet-topup/route.ts` verifies signed, timestamped events and idempotent credit; actual provider settlement, retries, reconciliation and operational secret management remain unverified. Do not enable live funding without provider integration and tests.
- Inspected central origin/signed CSRF guard, selected account/seller routes, `src/proxy.ts`, security headers and checkout; no complete endpoint-by-endpoint or penetration test was performed. `/admin` is deliberately 404; owner operations use a CLI. Session isolation, IDOR, races, delivery and authenticated flows require independent real-PostgreSQL and browser tests.
- Dynamic nonce CSP comes from `src/proxy.ts`; `next.config.ts` adds other headers, not a second CSP. Existing controls do not establish absence of XSS, SSRF, BOLA, or other vulnerability classes. Severity of untested areas is unknown, not zero.
- `security.txt` placeholder contact, broad browser route matrix, accessibility, functional email/OAuth and provider checks remain open. No UI changes were made. Full routes, loading/error states, responsive behavior and SEO have not been exhaustively audited.

## Environment inventory (names only)

- Public build variables: no application `NEXT_PUBLIC_*` references found in `src` by text search; this is not a full history secret scan.
- Database: `DATABASE_URL`, `DRIZZLE_KIT_DATABASE_URL`, `TEST_DATABASE_URL`, `ALLOW_REMOTE_TEST_DATABASE`, `ALLOW_REMOTE_MIGRATION`, `ALLOW_PRODUCTION_MIGRATION`, `CONFIRM_PRODUCTION_BACKUP`, `ALLOW_REMOTE_SEED`. Flags are operator/test controls, not public values.
- Authentication/security: `SESSION_SECRET`, `AUTH_SECRET`, `APP_ORIGIN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOTP_ENCRYPTION_KEY`, `TOTP_ENCRYPTION_KEY_ID`, `TRUST_PROXY_IP_HEADERS`, `TRUSTED_PROXY_HOPS`.
- Wallet/fulfillment: `WALLET_TOPUP_WEBHOOK_SECRET`, `FULFILLMENT_ENCRYPTION_KEY`, `FULFILLMENT_ENCRYPTION_KEY_ID`, `VAULT_MASTER_KEY`, `VAULT_MASTER_KEY_ID`, `VAULT_KEY_PEPPER`, `VAULT_MASTER_KEY_PREVIOUS`, `VAULT_MASTER_KEY_PREVIOUS_ID`, `CHECKOUT_MODE`.
- Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE`.
- Other/runtime: `SUPPORT_EMAIL`, `SUPPORT_BOT_URL`, `SUPPORT_BOT_USERNAME`, `EPHEMERAL_HYGIENE`, `NODE_ENV`, `NEXT_RUNTIME`, `NEXT_PHASE`. Tool/test settings are documented in `.env.example`, `playwright.config.ts` and `docs/deployment/VERCEL.md`. Provision secrets through a secure operator-managed channel, never in chat or Git. Key rotation without preserving previous keys can make encrypted data irrecoverable.

## Verification snapshot

- `npm ci`: passed, Node 22.22.3.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: passed after corrections.
- `npm test`: 221 total, 215 pass, 6 PostgreSQL-only skipped, 0 failures, before deterministic test correction; see current CI for follow-up.
- `npm audit --audit-level=high`: 0 high/critical, 11 moderate dev-tree advisories. `npm audit --omit=dev`: 0 vulnerabilities at time of review. No major upgrades applied.
- `npm run test:e2e`: timed out after 180s waiting for web server; server repeatedly rejected missing local production configuration, so no browser tests ran. Disposable PostgreSQL and test secrets are needed. GitHub CI's PostgreSQL and Playwright steps are the next verification opportunity, not a substitute for provider tests.
