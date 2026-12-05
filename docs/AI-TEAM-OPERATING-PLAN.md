# E-VORA AI Team — Operating Blueprint

**Status:** Architecture baseline only. No storefront code, database, credentials, or deployment settings changed.
**Base:** `main` at `847e4fdd91d2cc48ffbe038eb15af32073d786ca`.
**Branch:** `ai-team/e-vora-operations-blueprint`.

## Executive decision

Build an independent operations control plane, not a collection of chat prompts embedded in the storefront. It must continue scheduled work while the owner's device is offline, subject to the actual limits of the selected hosting and model providers. The system is free-first: it must stop when free quotas are exhausted and must never silently switch to paid usage.

The storefront and the AI operations system must have separate data stores, credentials, deployment projects, and failure domains.

## Current repository findings (verified from main)

1. The product is a Next.js 16 / React 19 / TypeScript digital-goods marketplace with PostgreSQL + Drizzle, bilingual Arabic/English UI, RTL/LTR, customer auth, Google OIDC, email OTP, cart, checkout, wallet, seller portal, vault/fulfillment and disputes.
2. Seller capabilities already exist: `/seller` and `/api/seller/**`; seller operations are tenant-scoped and require email verification, TOTP and owner approval before live publishing/stock actions. Do not recreate these.
3. Admin web UI is intentionally absent: `/admin` is a protected 404. Owner operations currently include a CLI. Do not expose an admin dashboard or weaken the hidden-admin policy without a separately reviewed security design.
4. `/support-bot` is only a bilingual link page. It reads `SUPPORT_BOT_URL` and `SUPPORT_BOT_USERNAME`; it does not contain an LLM runtime, agent tools, retrieval, or an AI memory system.
5. The current package manifest has no AI SDK/provider/agent framework dependency. There is no evidence of a running AI employee team today.
6. Checkout is deliberately non-live / fail-closed without a verified payment provider. AI agents must never enable payments, alter wallet balances, issue refunds, alter seller escrow/payouts, or change fulfillment states.
7. Email verification and password reset depend on SMTP environment configuration. Do not weaken verification to make onboarding appear to work.
8. Existing docs contain historical audits and trackers from earlier branches. Treat them as historical evidence; verify the current `main` code and latest CI before acting on any old status.

## Proposed organization and initial staffing

Use role-specialized agents, but do not launch every role as an independent always-on worker on day one.

| Role | Primary responsibility | Initial access |
|---|---|---|
| Executive Director | Owns task policy, assigns work, consolidates results, reports to owner | Read-only project metadata, task ledger, approval queue |
| Deputy / Operations Lead | Triage, decomposes work, checks duplicate tasks, coordinates specialists | Same as director; cannot approve owner-only actions |
| Frontend Engineer | Storefront, responsive UI, accessibility, AR/EN and RTL/LTR | Read-only repo initially; later isolated branch writes |
| Backend / Data Engineer | API, business logic, schema review, query performance | Read-only repo and schema docs; no live DB access |
| Security Engineer | Threat modeling, dependency review, auth/authorization checks | Read-only repo, CI and security reports |
| QA Engineer | Unit, integration, E2E, accessibility and regression plans | Read-only repo, test/Preview environments |
| Release Engineer | CI health, Preview verification, release notes and rollback planning | Read-only deployment metadata; no production deploy permission |

For MVP, instantiate Director + Deputy + QA/Security review roles. Frontend and Backend specialist profiles can initially be invoked as task roles using the same provider router. Expand only after measured evaluations show benefit.

## Control-plane architecture

- **Dashboard:** separate application/project, owner-only sign-in, Arabic-first, showing agent status, tasks, runs, approval requests, cost/quota counters, errors and audit history.
- **Orchestrator:** durable, resumable job execution with retry limits, idempotency, timeouts, schedules and explicit cancellation. Prefer a durable workflow primitive over an in-memory agent loop.
- **Model router:** provider-neutral interface with task-based model selection. A provider is eligible only after confirming its official API availability, current free quota, regional access, data retention/training terms, rate limits and tool/function-call support. Consumer chat subscriptions are not API credentials.
- **Memory:** dedicated isolated Postgres schema/database or separate project; task summaries and approved knowledge only. No customer secrets, passwords, API keys, raw payment data or private customer conversations by default.
- **Tool gateway:** allowlisted server-side tools. Agents never receive raw platform tokens. Each tool enforces its own authorization and validates inputs independently of model output.
- **Repository workflow:** inspect by default; write only to dedicated feature branches; require CI and human review before merge. No writes to main.
- **Deployment:** separate Preview environment for the control plane. Never deploy it into the storefront project as an unreviewed side effect.

## Approval and autonomy policy

### Auto-allowed (low risk, reversible)
- Read public/project metadata and repository files available to the configured integration.
- Produce audits, recommendations, documentation, test plans and draft reports.
- Run approved read-only checks and CI on isolated branches.
- Create draft branches/issues/PRs within the AI-team workstream.
- Propose UI/code patches on isolated branches after tests are defined.

### Approval required
- Any code change that changes API behavior, customer-facing promises, order lifecycle, seller permissions, data retention, dependencies, external communications, or schema.
- Any new connector, provider, model data-sharing route, paid service, or new secret scope.
- Any action with unclear blast radius or no tested rollback.

### Owner-only / prohibited to agents
- Production deploy, domain/alias changes, environment-secret changes or secret disclosure.
- Live database migrations, destructive SQL, customer data exports, account impersonation or access to private customer records.
- Payment activation, wallet credit/debit, refunds, seller payout, escrow/dispute resolution, fulfillment or stock mutations.
- Disabling auth, email verification, TOTP, CSRF, rate limits, tenant isolation or security controls.
- Paid API calls, paid infrastructure, or automatic paid fallback.

Models may recommend decisions; they do not grant themselves permissions. A second model review is not a security boundary. Enforce approvals in deterministic server-side code.

## Risk report format

Every approval request must contain: requested action, exact target, reason/evidence, expected benefit, possible harm, affected users/data, reversibility, tests already run, rollback method, estimated model/hosting quota impact, and a one-line recommendation. Duplicate requests are suppressed by an idempotency key and task-history lookup.

## Customer-facing AI needs (candidate backlog, not approved actions)

1. **Support assistant:** answer only from approved FAQ, policies, catalogue and order-status APIs. No invented prices/stock/delivery promises. Start read-only; escalate refunds, disputes, angry customers, account access, and unknown answers to a human.
2. **Product-content helper:** draft bilingual descriptions/tags from seller-submitted facts; seller/owner approves before publication. Never invent specs, compatibility, discounts or images.
3. **Seller onboarding helper:** explain missing setup steps and policy requirements; cannot approve sellers or alter seller gates.
4. **Operations digest:** summarize failed jobs, stale pending work, auth/email delivery health and support escalations without exposing secrets or customer PII.
5. **Search/discovery analyst:** aggregate privacy-safe search/no-result and catalogue coverage metrics; recommend taxonomy and filters, never fabricate demand.

Do not add an autonomous sales agent, refund bot, wallet bot or product publisher until there is real operational data, a tested policy corpus and explicit approvals.

## E-VORA technical agent backlog

1. CI / deployment monitor (read-only): identify Preview failures, group recurring errors and propose evidence-backed fixes.
2. Security reviewer (read-only): map routes, authorization, CSRF, rate limits, tenant isolation, secrets exposure and dependency advisories.
3. QA analyst (read-only): maintain route/role/browser test coverage and detect missing test cases.
4. Frontend specialist: audit responsive UI, accessibility, RTL and localization; create isolated PRs.
5. Backend/data specialist: review API and migration proposals; no live database credentials.
6. Release analyst: compare Preview vs intended commit, confirm checks and generate release/rollback notes.

## MVP delivery sequence

### Phase 0 — Evidence and provider gate
- Verify latest repo branch, PRs, CI and Preview deployment.
- Compare official provider APIs and free tiers; document terms and limits.
- Verify whether the chosen durable orchestration and storage can run within free-tier quotas.
- Do not create resources or secrets yet.

### Phase 1 — No-model control-plane MVP
- Separate dashboard, owner auth, task ledger, role profiles, approval inbox, audit trail and mock-agent dry runs.
- Prove duplicate suppression, pause/cancel, retries, access control and export/delete of agent memory.
- No connection to commerce DB or production Vercel project.

### Phase 2 — One provider, limited scope
- Add one confirmed free API provider behind the model router.
- Use only synthetic/public test data.
- Hard stop on quota exhaustion; no paid fallback.
- Run prompt-injection, tool-abuse, privacy and output-schema evaluations.

### Phase 3 — Read-only operational agents
- Connect GitHub and Vercel read-only metadata.
- Schedule deployment/CI summaries and repository security/QA reviews.
- Verify unattended execution and alerting.

### Phase 4 — Isolated draft contributions
- Allow feature branches and draft PRs with CI, code-owner review and rollback notes.
- No merge or Production deploy authority.

### Phase 5 — Customer-facing pilot
- Only after approved knowledge base, data minimization, human escalation, abuse controls and owner review.
- Draft-only support responses at first; measure factuality and escalation quality.

## Free-first and reliability reality

“Free forever” and guaranteed 24/7 uptime cannot be promised. Free API quotas, hosting limits, schedules, storage, provider terms and availability can change. The correct design is quota-aware and fail-closed: if a free provider or hosting allowance is unavailable, agents pause safely, retain queued tasks, and notify the owner. Never scrape consumer chat UIs or use a personal subscription as an undocumented backend.

## Required acceptance gates

- No path from agent prompt/model output directly to privileged production tools.
- Server-side RBAC and approval state checked on every write.
- All tools have allowlists, schemas, rate limits, timeouts and audit events.
- No secrets or PII in prompts/logs/memory unless separately approved and strictly necessary.
- Agent can be paused globally and per role.
- Idempotent retries; duplicate messages and side effects prevented.
- Tests for prompt injection, approval bypass, cross-tenant access, quota exhaustion, provider outage, retries and rollback.
- Cost/quota ceiling enforced before every model call.
- No production deployment, schema migration or commerce write in MVP.

## Current verified limitations / immediate work

- SMTP variables are not configured in the Preview environment as previously inspected; email verification/password reset cannot deliver until a real provider is configured. Do not disable verification.
- No actual agent runtime or provider connection is present in the repository.
- Existing marketplace code is more advanced than old planning docs suggest; re-audit the latest branch before proposing marketplace rewrites.
- The support-bot page is currently a link-only placeholder controlled by `SUPPORT_BOT_URL` and `SUPPORT_BOT_USERNAME`.

## Next concrete implementation ticket

Build Phase 1 as a separate control-plane app with mock agents, owner-only authentication, persistent task/approval/audit tables, and no external model calls. Before choosing hosting/database, publish a current free-tier compatibility matrix and verify that schedules/background execution are genuinely supported at zero cost. Keep it out of the storefront repository runtime unless a separate, reviewed architecture decision explicitly approves a monorepo workspace.
