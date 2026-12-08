# E-Vora Production Readiness Report — 2026-12-08

> Rebuilt and verified on branch `arena/a597dbea-web-stor` (atop `main` `4cf2f1fafb5179b05aa6a8e091402ef0114be373`).  
> Scope: Security hardening for listing availability, cart/checkout isolation, CSRF/origin validation, dynamic SEO/sitemap generation, and honest production vs. Preview readiness assessment.

## 1. Readiness Verdict

**Verdict: NOT READY for real-money Production commerce; READY for read-only Preview verification.**

Blocking reasons (see also `docs/BLOCKED.md` and `docs/DECISIONS.md`):
- **Payment provider not integrated (`CHECKOUT_MODE=disabled` in production):** Production checkout fails closed (`503 CHECKOUT_DISABLED`); demo checkout is explicitly refused in `NODE_ENV=production` (`src/lib/env.ts`, `src/lib/checkout-mode.ts`).
- **Auth & mail delivery dependencies:** Email verification / password reset requires complete SMTP configuration (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`), and Google OAuth requires `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`.
- **Preview isolation boundary:** `VERCEL_ENV=preview` operates strictly in read-only mode without `DATABASE_URL`, failing mutations closed at `503 PREVIEW_READ_ONLY` (`src/proxy.ts`, `src/lib/security/preview-safety.ts`).

---

## 2. Listing Availability & Storefront Hardening

### Fixed in this rebuild
1. **Preventing synthetic showcase resurrection (`src/lib/catalog.ts` — `getPreviewOnlyRows`)**
   - Previously, `getPreviewOnlyRows` subtracted only slugs returned by `PUBLIC_PRODUCT_VISIBILITY` queries from `SHOWCASE_CATALOGUE`.
   - If a real database product sharing a showcase slug was unpublished (`isActive = false`) or belonged to a non-approved/suspended seller, it was excluded from the public query and could be resurrected as a synthetic showcase entry.
   - `getPreviewOnlyRows` now queries `products.slug` unconditionally (`inArray(products.slug, showcaseSlugs)`) so any slug backed by a real database row is never synthesized into public listings (`getFeaturedProducts`, `getFilteredProducts`, `getProductBySlug`, `getOmniboxIndex`, `getMarketplaceHomeSections`, `getComplementaryProducts`).
2. **Strict `APP_ORIGIN` runtime validation (`src/lib/env.ts` — `validateEnv`)**
   - `APP_ORIGIN` now explicitly rejects embedded credentials (`username`/`password`), non-root paths, query strings (`?`), fragments (`#`), and non-HTTP(S) schemes at boot (`assertValidEnv` via `src/instrumentation.ts`), matching `src/lib/seo.ts` and `src/lib/security/allowed-origins.ts`.

### Preserved controls from `main`
- **Unified public visibility predicate (`src/lib/marketplace/product-visibility.ts`):** `PUBLIC_PRODUCT_VISIBILITY` requires `products.isActive = true` AND either `products.sellerId IS NULL` (platform listing) or an `approved` seller profile (`seller_profiles.status = 'approved'`).
- **Cart & checkout enforcement (`src/lib/db/cart-operations.ts`, `src/lib/db/demo-order.ts`, `src/app/api/cart/items/route.ts`, `src/app/api/cart/items/[id]/route.ts`, `src/app/api/checkout/route.ts`):**
  - Adding unavailable or suspended-seller products is rejected.
  - Existing cart rows report `availableStock = 0` via `getCartSummary`, `PATCH /api/cart/items/[id]` removes unavailable lines, and `recordDemoOrder` / `POST /api/checkout` refuses checkout with HTTP `409 PRODUCT_UNAVAILABLE` (`{ status: "unavailable", productName }`) without creating orders.
- **Seller publish/unpublish authorization (`src/app/api/seller/products/[productId]/route.ts`):** Seller listing updates enforce `guardMutatingRequest`, `requireSellerUser` for deactivation/archival, and full `requireLiveSeller()` (verified email + approved seller status) before publishing (`isActive: true`).
- **Database defense-in-depth (`drizzle/0011_rls_and_ledger_guard.sql`):** Row-Level Security enabled across public schema tables and ledger truncation guard intact.

---

## 3. CSRF, Origin, Security Headers, & SEO Audit

- **CSRF & Origin Validation (`src/lib/security/request-guard.ts`, `src/lib/security/csrf.ts`, `src/lib/security/allowed-origins.ts`):**
  - All 26 browser-facing mutating API route files (28 handlers) enforce `guardMutatingRequest` (method validation, `Origin`/`Referer` comparison against explicit `APP_ORIGIN` and Preview allowlist, signed double-submit CSRF verification via `/api/auth/csrf`, and tier-1 threat-shield ban enforcement).
  - `/api/webhooks/wallet-topup` is exempt from browser CSRF cookies and instead enforces HMAC signature verification, timestamp replay window, rate limits, and ban checks.
- **Request Shield (`src/proxy.ts`):**
  - Per-request CSP nonce (`script-src 'nonce-...' 'strict-dynamic'`), `frame-ancestors 'none'`, `object-src 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - Unconditional `404` on `/admin` web routes (`private, no-store`) and read-only `503 PREVIEW_READ_ONLY` blocking on mutating routes in `VERCEL_ENV=preview`.
- **Dynamic Sitemap & Robots (`src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/seo.ts`):**
  - Request-time (`export const dynamic = "force-dynamic"`) generation emitting only public indexable paths, enabled market slugs, and `getPublicProductSlugs()` (real `PUBLIC_PRODUCT_VISIBILITY` products only, capped under the 50,000 sitemap URL limit).
  - Canonical origins read exclusively from validated `APP_ORIGIN` / Preview origin helpers, never untrusted `Host` headers.

---

## 4. Production Environment Variable Inventory (Names Only)

Never commit secret values or touch Production secrets in branches/PRs. Required and optional runtime environment variable names (validated in `src/lib/env.ts` and `src/lib/db/config.ts`):

- **Database:** `DATABASE_URL` (required in Production; intentionally withheld in read-only Vercel Preview)
- **Sessions, Auth, & Webhook Secrets (32+ chars in Production):** `SESSION_SECRET`, `AUTH_SECRET`, `WALLET_TOPUP_WEBHOOK_SECRET`
- **Encryption & Split-Key Vault (32-byte hex/base64url + key ID):** `TOTP_ENCRYPTION_KEY`, `TOTP_ENCRYPTION_KEY_ID`, `FULFILLMENT_ENCRYPTION_KEY`, `FULFILLMENT_ENCRYPTION_KEY_ID`, `VAULT_MASTER_KEY`, `VAULT_MASTER_KEY_ID`, optional `VAULT_KEY_PEPPER`
- **Origin & Proxy Controls:** `APP_ORIGIN`, `TRUST_PROXY_IP_HEADERS`, `TRUSTED_PROXY_HOPS`, `EPHEMERAL_HYGIENE`, `CHECKOUT_MODE` (`disabled` in Production)
- **Optional Integrations:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE`, `SUPPORT_EMAIL`

---

## 5. Local Verification Snapshot (Before Push)

Executed on `/home/user/web-stor` (`arena/a597dbea-web-stor`):
- `npm run typecheck` (`tsc --noEmit`): **Passed** (exit `0`)
- `npm run lint` (`eslint`): **Passed** (exit `0`)
- `npm test` (`tsx --test tests/*.test.ts`): **339 total — 333 passed, 0 failed, 6 skipped** (the 6 skipped tests require external PostgreSQL `TEST_DATABASE_URL`, executed in GitHub Actions `Quality checks`)
  - Includes new `tests/listing-availability.test.ts` (3 PGlite integration tests verifying unpublished & suspended-seller rejection across `addToCartLine`, `recordDemoOrder`, `getCartSummary`, and real `src/lib/catalog.ts` queries)
  - Includes updated `tests/hardening.test.ts` (`APP_ORIGIN` credential/query/fragment/path/scheme rejection)
- `npm run build` (`next build`, Next.js `16.4.6` Turbopack): **Passed** (exit `0`)
- `npm run test:preview-runtime` (local built server in `VERCEL_ENV=preview` without `DATABASE_URL`): **Passed** (`health: 503`, `homepage: 200`, `markets: 200`, `sitemap.xml: 200`, `robots.txt: 200`, `product JSON-LD: 200`, write routes blocked at `503`)
- `node scripts/scan-headers.mjs http://127.0.0.1:4319`: **Passed** (`ALL HEADER CHECKS PASSED`)
- `npm audit --omit=dev` and `npm audit --audit-level=high`: **Passed** (`found 0 vulnerabilities`)
- Full PostgreSQL 16 migrations + write-smoke + Playwright Chromium E2E: delegated to GitHub Actions workflow `.github/workflows/quality.yml` upon push to `arena/a597dbea-web-stor`.
