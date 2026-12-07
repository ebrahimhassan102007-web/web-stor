# Read-only Preview deployments

Preview deployments can inherit project environment variables, so they must not point at the live PostgreSQL database.

The Preview safety boundary has two parts:

1. The Vercel project's `DATABASE_URL` is scoped to **Production only**. Preview builds and functions therefore have no configured database connection. Do not add a Preview database credential unless it points to a disposable, isolated database.
2. When `VERCEL_ENV=preview`, the Next.js proxy covers API paths and rejects every non-safe HTTP method before a route handler or Server Action runs. It also rejects the Google OAuth start/callback GETs, which persist or consume state. Preview skips threat-record writes, session last-used/expiry cleanup, and opportunistic database hygiene.

Build-time deployment verification reports that Preview did not contact a database. The opt-in runtime smoke suite is also skipped because it exercises account, cart and checkout write paths. Production verification and configuration remain unchanged.

This guard protects application requests; it is not a substitute for keeping Preview database credentials absent. No database migration, schema change, or database mutation is part of the market-hub work.

Environment-variable changes do not retrofit existing deployments. Before relying on a newly isolated Preview configuration, remove any READY Preview deployments created while the Production database credential was available to Preview, then verify the environment-variable target and shared variables again. On 2026-12-07, `DATABASE_URL` was confirmed Production-only, no team-shared environment variables were present, and all 48 pre-isolation READY Preview deployments were deleted before a new Preview was created.
