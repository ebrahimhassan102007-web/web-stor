# Vercel deployment runbook (E-Vora / web-stor)

This document explains how the project is expected to build and run on Vercel, what
the repository guarantees, and how to diagnose a failed deployment **without**
touching application code.

It exists because of a real incident: several *Preview* deployments failed one to
three seconds after they started, while every *Production* deployment of the very
same commit tree succeeded. Section 4 records the evidence and the conclusion.

---

## 1. What the repository guarantees

| Guarantee | How it is enforced | Regression test |
| --- | --- | --- |
| `next build` never needs a runtime secret | strict env validation is deferred to server start (`assertValidEnv` is a no-op under `NEXT_PHASE=phase-production-build`) | `tests/vercel-deployment.test.ts` |
| The runtime still fails closed | `assertValidEnv()` runs on every server start and still throws on any missing/short secret | `tests/vercel-deployment.test.ts`, `tests/hardening.test.ts` |
| The build always has its tooling | `vercel.json` pins `installCommand` to `npm ci --include=dev` (Tailwind, PostCSS and TypeScript live in `devDependencies`) | `tests/vercel-deployment.test.ts` |
| A deterministic Node runtime | `package.json` → `"engines": { "node": "22.x" }`, the same major CI uses | `tests/vercel-deployment.test.ts` |
| No database work at build time | every data route is dynamic (`ƒ`); `sitemap.ts`, `robots.ts`, `manifest.ts` and `icon.svg` import no DB/catalogue module | `tests/vercel-deployment.test.ts` |
| Schema changes are a separate, idempotent step | `npm run db:migrate` (`tsx scripts/migrate.ts`) applies `drizzle/0000…0010` and is safe to re-run | `tests/migration-runner.test.ts`, `tests/postgres-migration-compatibility.test.ts` |

### Build lifecycle on Vercel

```
git push ──► clone ──► npm ci --include=dev ──► npm run build (next build) ──► upload
                       installCommand            buildCommand                  artefacts
```

A healthy build takes **20–35 s** once the dependency cache is warm, and ~40–90 s
cold. Anything that reports a result in **1–3 s** never reached `next build`.

---

## 2. Environment variables (names only — never commit values)

Set these in **Project → Settings → Environment Variables** and tick **both**
`Production` and `Preview` (and `Development` if you use `vercel dev`). A variable
that exists only for Production makes Previews render fail-closed 500s, and hides
configuration mistakes until release day.

**Core**

- `DATABASE_URL`
- `DATABASE_CA_CERT` (PEM-encoded CA certificate required for all non-loopback PostgreSQL hosts; literal `\n` escapes are supported for single-line env inputs)
- `APP_ORIGIN`
- `SESSION_SECRET` (≥ 32 chars)
- `AUTH_SECRET` (≥ 32 chars)

**Wallet / webhooks**

- `WALLET_TOPUP_WEBHOOK_SECRET` (≥ 32 chars)

**Two-factor (TOTP)**

- `TOTP_ENCRYPTION_KEY` (32 bytes: 64 hex chars or 43 base64url chars)
- `TOTP_ENCRYPTION_KEY_ID`

**Fulfilment vault**

- `FULFILLMENT_ENCRYPTION_KEY` (32 bytes, same encoding rules)
- `FULFILLMENT_ENCRYPTION_KEY_ID`

**Digital-goods vault v2 (split key)**

- `VAULT_MASTER_KEY` (32 bytes, mandatory)
- `VAULT_MASTER_KEY_ID`
- `VAULT_KEY_PEPPER` (optional second share, 32 bytes)

**Providers (only when the feature is enabled — configure all of a group or none)**

- Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Email/SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`
- Redis/rate-limit (optional): `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`

Rules enforced at runtime:

- keys must be given **as a pair** with their `*_KEY_ID`;
- keys must decode to exactly 32 bytes;
- `APP_ORIGIN` must be an origin (no path) and `https:` in production;
- `CHECKOUT_MODE=demo` is refused in production.

Generate a key locally without printing it into shell history twice:

```bash
node -e 'const c=require("crypto");console.log(c.randomBytes(32).toString("hex"))'
```

---

## 3. Database migrations (never from a build)

Migrations are **not** run by `next build` or by server start — by design, so a
Preview deployment can never mutate the production schema.

```bash
# from a trusted shell / CI job with DATABASE_URL pointing at the target database
npm run db:migrate      # idempotent: 0000 … 0010, already-applied files are skipped
npm run db:seed         # optional, only when you intentionally want sample data
```

Order of a release:

1. Run `npm run db:migrate` against the target database.
2. Merge to `main` (this triggers the Production deployment).
3. Smoke-check `/`, `/products`, `/login`, and one authenticated `/account` page.

`drizzle/meta/_journal.json` is the source of truth for applied order; the migration
runner records each applied file and refuses to re-apply it, so re-running the
command is always safe.

---

## 4. Incident record — “Deployment has failed” with no log line

### Observed (GitHub commit statuses, project `web-stor`)

| Commit | Type | Vercel | Duration |
| --- | --- | --- | --- |
| `1161e65` | merge → `main` (Production) | success | 39 s |
| `01579bc` | merge → `main` (Production) | success | 35 s |
| `8555d4b` | branch (Preview) | success | 21 s |
| `c25a9db` | branch (Preview) | success | 34 s |
| `b2859d0` | branch (Preview) | **failure** | **1 s** |
| `08f8394` | branch (Preview) | **failure** | **1 s** |
| `9b79b46` | branch (Preview) | **failure** | **1 s** |

Every failure in the last 40 commits resolved in **1–3 s**; every success took
**20–35 s**. Failures are *not* correlated with the commit author (a commit by the
automation identity succeeded; commits by the repository owner's own address both
succeeded and failed).

### Reproduction (local, faithful to Vercel)

```bash
git archive HEAD | tar -x -C /tmp/vercel-sim
cd /tmp/vercel-sim
env -i PATH="$PATH" HOME="$HOME" npm ci --include=dev
env -i PATH="$PATH" HOME="$HOME" \
  NODE_ENV=production VERCEL=1 VERCEL_ENV=preview CI=1 \
  npm run build        # → exit 0, full route table, 18 s, zero secrets in env
```

The build succeeds with **no** `DATABASE_URL`, `SESSION_SECRET`, `AUTH_SECRET`,
`*_ENCRYPTION_KEY` or `VAULT_*` value present, so neither `NEXT_PHASE` handling,
peer dependencies, the Node version nor the build command can be the cause.

### Conclusion

The repository is not the cause. A 1–3 s failure is returned *before* the build
container executes `npm run build`, so the fault is in Vercel-side state that is
evaluated per deployment, not in the code. The realistic candidates, in the order
worth checking:

1. an integration (database/storage/Redis) whose **preview-environment provisioning**
   fails — the deployment is rejected while its resources are being created;
2. a **usage/quota** or **team/permission** limit reached on the plan;
3. a project **“Ignored Build Step”** that exits non-zero;
4. a project-level **Install Command** override such as `npm ci --omit=dev` — with
   Tailwind/PostCSS/TypeScript being `devDependencies`, that fails in ~2.5 s at the
   first CSS import (this is exactly the failure mode `vercel.json` now prevents).

### Dashboard checklist (in this order)

1. **Project → Deployments** → open the failed deployment → **Building** tab.
   - *No log at all / “Queued” then failed* → step 2.
   - *A log ending at install or at “Build error occurred”* → the log names the cause;
     fix that, not the code.
2. **Project → Settings → Integrations** (and **Storage**): confirm every attached
   resource shows “Connected”. Reconnect/de-provision the integration if it shows an
   error — a Resource Provisioning failure is reported as a failed deployment.
3. **Project → Settings → General → Build & Development Settings**: verify
   Framework Preset = Next.js, Root Directory = repository root, and that
   *Install Command* / *Build Command* are **not** overridden (the repository now
   provides both). Check *Ignored Build Step* is empty.
4. **Project → Settings → Environment Variables**: every name in section 2 exists and
   is scoped to **Preview** as well as Production. Re-“Save” one variable to force a
   fresh environment for the Preview target.
5. **Team → Settings → Usage**: check build minutes / deployment quota; an exhausted
   quota rejects new deployments immediately.
6. **Deployments → (failed) → ⋯ → Redeploy** with *Clear build cache* enabled.
7. If a Preview still fails in ~1 s, run the CLI with a project token to read the
   real message:
   `npx vercel inspect dpl_<id> --logs` (this is the command Vercel prints in the
   failing commit status).

### What was hardened in the repository anyway

- `assertValidEnv()` no longer runs during the build phase (defence in depth: a future
  statically prerendered page can never crash a build over a runtime-only secret).
  Runtime validation is unchanged and still fails closed.
- `vercel.json` pins `npm ci --include=dev` and `npm run build`, so a project-level
  override or a stray `NPM_CONFIG_PRODUCTION=true` cannot strip the build tooling.
- `engines.node = "22.x"` pins the build image to the same Node major as CI.
- `tests/vercel-deployment.test.ts` locks all of the above.

---

## 5. Preview deployments: `Resource provisioning failed` (open item)

### Confirmed cause

Every Preview deployment since the legacy Neon store was orphaned fails in about
one second with `errorCode: BUILD_FAILED`, `errorMessage: "Resource provisioning
failed"`. A one-second failure is returned **before** the build container runs, so
it is provisioning of an attached resource, not the code.

The project still carries the **14 `integration-store-secret` variables** minted by
the old Neon integration (`store_Gc03p780Y1DbDm3R`, integration
`oac_3sK3gnG06emjIEVL09jjntDD`, product `iap_SYm1SIDap0OBqOvV`). Their keys are the
standard Neon set — `POSTGRES_URL`, `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`,
`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_DATABASE`,
`PGHOST`, `PGHOST_UNPOOLED`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGSSLMODE`,
`DATABASE_URL`* — and **each one still targets `preview` as well as `production`**.
Because they target Preview, Vercel tries to provision that store for every Preview
build and rejects the deployment when it cannot.

\* `DATABASE_URL` (`S6njKnImFD4gPpeU`) is Production-scoped; the Preview database
is the separate, manually managed `SZnwV4b4UMZ89Tz7`. The two must not be merged.

### Why it is not fixed from this repository

Those variables belong to the integration, not to the application:

- their values are secret and must not be read or re-created by hand;
- deleting one removes it from **Production** as well, which would take the live
  database URL with it;
- re-scoping a target is an integration operation, not an application change.

It is therefore a **dashboard step**, deliberately left to the owner of the Vercel
account. It is recorded here with the exact IDs so it takes one minute.

### The step (Vercel dashboard, Preview only — leave Production untouched)

1. **Project `web-stor` → Settings → Environment Variables.**
2. Filter by **Preview**. For every variable whose *Source* is the Neon integration
   (`integration-store-secret`), use **Edit → untick `Preview` → Save**, keeping
   `Production` ticked. Variables already confirmed on this project:
   `POSTGRES_HOST` `ESWmSbVRnXXoIeQJ`, `POSTGRES_PASSWORD` `Bk659ktOWTY88Dia`,
   `PGUSER` `zisNtyK5ipM1qTuR`, `PGHOST` `rIWUbGZmfr1iT0AX`,
   `PGDATABASE` `btdjhuFa4OnmTnEH`, `PGHOST_UNPOOLED` `FTEKkOCeVTuIzHBS`,
   `POSTGRES_URL_NON_POOLING` `dEOtUsQaT6sGGh6i`,
   `PGPASSWORD` `Z3PlAYOB3s4D4ScC`.
3. Alternatively **Settings → Integrations → Neon → Manage → Uninstall/Disconnect**
   and then re-scope the remaining variables; the Preview database is already
   provided by `DATABASE_URL` (`SZnwV4b4UMZ89Tz7`) and needs nothing from Neon.
4. **Project → Settings → General → Node.js Version**: set **22.x** to match
   `engines.node` in `package.json` and CI. The dashboard currently pins `24.x`,
   which runs the build on a different major than every test.
5. Redeploy the branch with *Clear build cache* and confirm the deployment reaches
   `READY` in 20–40 s.

Until step 2 is done, a green Preview is impossible for any branch, no matter what
the code does — the environment, not the repository, is what fails.

## Working Preview environment (`web-stor-preview`)

The Preview pipeline above is blocked by the Neon integration on project
`web-stor`. A second, clean project now exists next to it and does not touch
Production:

| | |
| --- | --- |
| Project | `web-stor-preview` — `prj_qNhqJ0LkrOSvtRAAfpU43hUlpZ9C` |
| URL | https://web-stor-preview.vercel.app |
| Git | same repository, Production Branch `main`, Preview Branch `arena/35704321-web-stor` |
| Database | Supabase project `biyhimmuknwumghuhjos` (`eu-west-2`), schema identical to `0000`–`0011` (253 columns, matching fingerprint), demo catalogue only — no users, no orders |
| Integrations | none — no Neon store is attached, so nothing can fail to provision |
| Build | `npm run build`, with `VERIFY_DEPLOYMENT=1` set so npm's `prebuild` hook runs the probe first |
| Install | `npm ci --include=dev`, Node 22.x (`engines.node`) |

`DATABASE_URL` is a Supavisor pooler URL (`aws-0-eu-west-2.pooler.supabase.com:6543`)
with a dedicated, least-privilege login (`evora_app`, granted per-table policies so
the row security added in `0011` does not hide the catalogue). The login must be
written `evora_app.biyhimmuknwumghuhjos`: Supavisor reads the project ref out of the
username and rejects a bare role with `(ENOIDENTIFIER) no tenant identifier
provided` — an error that looks like a dead endpoint but is only a missing suffix. The pooler is the
only endpoint reachable from a Vercel function: the direct host
(`db.<ref>.supabase.co`) is IPv6-only and Vercel's runtime has no IPv6 egress.

Every mutation is origin-checked against `APP_ORIGIN` **and** the hostnames Vercel
reports for the deployment (`VERCEL_URL`, `VERCEL_BRANCH_URL`,
`VERCEL_PROJECT_PRODUCTION_URL`). Vercel serves one deployment on several
hostnames; trusting `APP_ORIGIN` alone makes sign-in, cart and checkout fail with
a CSRF rejection whenever a reviewer opens a different one of them. Matching is
exact, so a look-alike host is still refused.

### Request-level proof (`postbuild`)

`READY` proves artifacts exist, not that the server answers. Every storefront
page is dynamic, so a database that is reachable during the build and unreachable
at request time still deploys green and then serves `500` on every URL.

`npm run build` therefore ends with `scripts/smoke-runtime.ts` (gate:
`SMOKE_DEPLOYMENT=1`). It boots the built server in the same container with the
same environment, then over real HTTP checks the homepage, catalogue, a product
page, login, cart and checkout pages, `/api/health`, a catalogue query, a
**sign-in** (a verified account is seeded with the app's own password hashing,
then deleted), a **cart write** and **checkout**. The CSRF token and cookies are
threaded exactly as a browser would send them. Deliberate refusals are accepted
(`CHECKOUT_DISABLED`); an unhandled `5xx` fails the build, so a broken runtime
can never be promoted. One compact `runtime-smoke {...}` line is printed.

The Supabase project created for this work, `web-stor-preview`
(`twtdrdogzwaptbsdenst`, `us-east-1`), is **not usable from Vercel yet**: it holds
the same schema and seed, but Supavisor has no tenant registered for it in any
cluster or region — every endpoint answers `XX000 Tenant or user not found`
before a password is even checked, while a sibling project in the same
organisation resolves normally. `npm run discover:database` reproduces this in
one build. Until Supabase provisions that tenant, point the deployment at a
pooler that has one. Migrations are
**not** run by the build; they are an explicit operator step
(`npm run db:migrate`), so a deploy can never mutate the schema.

### `npm run verify:deployment`

A deployment can report `READY` and still return 500 on every page: every
storefront page is `force-dynamic`, so `next build` never opens a database
connection, and nothing observes a bad `DATABASE_URL` until a human opens the
URL. `scripts/verify-deployment.ts` runs the homepage's actual data path —
`validateEnv()`, a connection check, catalogue counts, then
`getCategoriesWithCounts()`, `getMarketplaceHomeSections()` and
`getActivePublicPromos()` — from the deployment's own region and credentials,
prints counts and booleans only, and exits non-zero when any of it is unhealthy.

It runs from npm's `prebuild` hook, which fires before `next build` on every
path — Vercel ignores a custom Build Command for deployments created through the
API and always runs the framework default, so the hook is the only reliable
place. The hook no-ops unless `VERIFY_DEPLOYMENT=1` is set, which keeps CI,
local builds and any project that has not opted in building without a database.

With the flag on, a deployment with an unreachable or empty database fails
loudly at build time instead of serving a 500.
`GET /api/health` answers the same question at runtime for anyone with the URL.

```bash
npm run verify:deployment                       # against $DATABASE_URL
npm run verify:deployment -- --allow-empty-catalog
```

---

## 6. PostgreSQL TLS configuration and `DATABASE_CA_CERT`

### 6.1 Problem background (`SELF_SIGNED_CERT_IN_CHAIN`)

- **Observed error:** `web-stor-preview` Production deployment `dpl_8VDeS786DRhW5r31CA3kZ6qPs1yw` (`main` `20188cb`) failed at `prebuild` (`npm run verify:deployment`) with `self-signed certificate in certificate chain` (`SELF_SIGNED_CERT_IN_CHAIN`) while executing `select 1`.
- **Verified code & environment facts:**
  - Deployment `dpl_8VDeS786DRhW5r31CA3kZ6qPs1yw` had `DATABASE_URL` configured without `DATABASE_CA_CERT`.
  - Prior `main` runtime code (`src/lib/db/index.ts`) initialized `new Pool({ connectionString: resolveDatabaseUrl(), max: 10 })` without an explicit `ssl.ca` configuration; `resolveDatabaseUrl()` set `sslmode=verify-full` and relied solely on Node.js's built-in root trust store.
  - Installed `pg@8.23.0` / `pg-connection-string@2.14.1` merges parsed URL SSL parameters on top of programmatic `Pool`/`Client` options (`Object.assign({}, config, parse(config.connectionString))`). Without stripping SSL query parameters from `connectionString`, URL parameters (`sslmode`, `sslrootcert`, `ssl`, etc.) can override programmatic `ssl` options. Additionally, `pg` sets TLS `servername` only for DNS hostnames and omits `host`/`servername` for IP literals, causing `tls.connect` to check `"localhost"` unless `ssl.host` is passed explicitly.
- **Why explicit CA verification is required:** Node.js only trusts CAs bundled into its default root store; when a remote PostgreSQL host or pooler terminates TLS with a chain anchored in a project CA not present in Node's trust store (or when URL/driver parameters conflict), TLS verification rejects the chain. *(Note: the exact live Production server certificate chain could not be inspected from the sandbox or connectors, so this runbook does not assume Supabase certificates are universally absent from Node's trust store.)* Explicit CA configuration via `DATABASE_CA_CERT` plus stripped URL SSL parameters ensures verified TLS with `rejectUnauthorized: true`, `minVersion: "TLSv1.2"`, and preserved hostname verification (`checkServerIdentity`).

### 6.2 Acquiring `DATABASE_CA_CERT` from Supabase

> **UI path note:** Supabase's current CA download endpoint is not exposed through the read-only Supabase connector, so verify the navigation labels below in the Supabase Web UI if the dashboard layout changes.

1. Open **Supabase Dashboard → Project → Database Settings → SSL Configuration**.
2. Download the current project CA certificate (e.g., `prod-ca-2021.crt` or the project's active CA bundle).
3. Verify the downloaded file is **PEM-encoded X.509 certificate text** (`-----BEGIN CERTIFICATE-----` ... `-----END CERTIFICATE-----` blocks only — never a private key).
4. Store the PEM contents in the Vercel environment variable **`DATABASE_CA_CERT`** (both multiline PEM and single-line `\n`-escaped strings are accepted by `parseDatabaseCaCert`).
5. **Never** commit certificate contents, `DATABASE_URL`, or credentials to source code, `.env.example`, or Git.

### 6.3 Required Vercel environment configuration

- **`web-stor-preview` (`prj_qNhqJ0LkrOSvtRAAfpU43hUlpZ9C`):** `DATABASE_CA_CERT` is required for any live remote Preview database connection (alongside an isolated Preview `DATABASE_URL`). *(Verified state at time of writing: Preview builds without `DATABASE_URL` and `DATABASE_CA_CERT` run in read-only mode without contacting a database; `DATABASE_CA_CERT` is not configured in either Preview or Production.)*
- **`web-stor` (`prj_JjGNJbc4Zb4VdO7MzkEtxzqaRIjy`):** `DATABASE_CA_CERT` is required for Production remote database connections. *(Verified state at time of writing: `DATABASE_CA_CERT` is not configured in `web-stor` Production or Preview.)*
- **Owner prerequisites before merging/deploying:** The project owner must add `DATABASE_CA_CERT` in Vercel and test it on Preview before merging and deploying this TLS change. **Production environment variable changes, Production deployments, and Production promotions require explicit owner authorization and are never performed automatically.**

### 6.4 Fail-closed security guarantees

For every non-loopback host (including unspecified addresses `0.0.0.0` / `::`, RFC1918 private IPv4 ranges, IPv4/IPv6 link-local addresses, and remote/container hostnames):

- Missing `DATABASE_CA_CERT` throws an immediate configuration error before opening any network socket (`assertDatabaseConfigured` / `resolveDatabaseConnectionConfig`).
- Empty, malformed, non-PEM, invalid X.509, or private-key values in `DATABASE_CA_CERT` fail closed.
- URL overrides (`ssl`, `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, `uselibpqcompat`, `sslnegotiation`) are stripped, and any `host*` query override (`host`, `hostaddr`, `hostaddr_replica`, case-insensitive) is rejected.
- `rejectUnauthorized: true`, `minVersion: "TLSv1.2"`, and Node's default `checkServerIdentity` hostname check remain enabled. No insecure fallback (`rejectUnauthorized: false`, `sslmode=no-verify`, or plaintext) is permitted.

Only explicit local loopback targets (`localhost`, `localhost.`, `127.0.0.0/8`, `::1`) default to `ssl: false` when `DATABASE_CA_CERT` is unset (or enforce verified TLS when `DATABASE_CA_CERT` is set).

### 6.5 CA rotation, verification, and rollback recovery

- **CA rotation:** When Supabase rotates or updates its CA certificate, download the updated CA bundle (concatenate the existing and new PEM CA blocks while both may be served — `parseDatabaseCaCert` validates multi-certificate PEM chains), update `DATABASE_CA_CERT` in Vercel Preview first, verify Preview passes, then update Production with owner authorization and remove the retired CA block after cutover.
- **Verifying a certificate update:**
  1. Run `npm run verify:deployment` in the target environment (`tls:missing-or-invalid-ca` or `tls:certificate-verification` indicates a missing/mismatched CA).
  2. In an isolated Preview deployment with Preview `DATABASE_URL` + `DATABASE_CA_CERT`, run `npm run test:preview-runtime` and confirm `positive path: connected (query succeeded)`.
  3. Confirm `GET /api/health` returns `200` (`database: "connected"`) and runtime logs contain no `SELF_SIGNED_CERT_IN_CHAIN` errors.
- **Recovering from a failed deployment:** Inspect build logs (`deployment-verification` output) to distinguish `tls:missing-or-invalid-ca` from `tls:certificate-verification` (endpoint/CA mismatch). Confirm `DATABASE_URL` matches the intended Supabase Dashboard → Connect → URI and `DATABASE_CA_CERT` matches that project/endpoint, fix the Preview env first, and redeploy with cleared build cache (or roll back the Vercel Production alias to the previous healthy deployment if an active deployment is impacted).
- **Important caveat on reverting PR #53:** Reverting PR #53 does **not** guarantee database availability, because the previous configuration (`sslmode=verify-full` without `DATABASE_CA_CERT`) already failed TLS verification with `SELF_SIGNED_CERT_IN_CHAIN` (`dpl_8VDeS786DRhW5r31CA3kZ6qPs1yw`).

