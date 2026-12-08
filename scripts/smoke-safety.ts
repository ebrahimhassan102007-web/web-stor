import {
  assertTestDatabaseTarget,
  type TestDatabaseTarget,
} from "../src/lib/db/test-database";

type SmokeEnvironment = {
  readonly CI?: string;
  readonly WRITE_SMOKE_TEST?: string;
  readonly VERCEL?: string;
  readonly VERCEL_ENV?: string;
  readonly NODE_ENV?: string;
  readonly DATABASE_URL?: string;
  readonly TEST_DATABASE_URL?: string;
  readonly DRIZZLE_KIT_DATABASE_URL?: string;
  readonly DIRECT_URL?: string;
  readonly POSTGRES_URL?: string;
  readonly POSTGRES_PRISMA_URL?: string;
  readonly POSTGRES_URL_NON_POOLING?: string;
  readonly PGHOST?: string;
  readonly PGHOSTADDR?: string;
  readonly PGPORT?: string;
  readonly PGDATABASE?: string;
  readonly PGUSER?: string;
  readonly PGPASSWORD?: string;
  readonly PGSSLMODE?: string;
  readonly PGSERVICE?: string;
  readonly PGSERVICEFILE?: string;
};

const DATABASE_URL_ALIASES = [
  "DRIZZLE_KIT_DATABASE_URL",
  "DIRECT_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
] as const;

const PG_CONNECTION_OVERRIDES = [
  "PGHOST",
  "PGHOSTADDR",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "PGSSLMODE",
  "PGSERVICE",
  "PGSERVICEFILE",
] as const;

/**
 * Validate a CI database without opening a socket. The app and smoke helper
 * must use the exact same explicit TEST_DATABASE_URL, and the shared test DB
 * guard must prove it is a local *_test database. Remote opt-ins are ignored.
 */
export function resolveCiSmokeDatabaseTarget(
  env: SmokeEnvironment = process.env,
): TestDatabaseTarget {
  if (env.CI !== "true" || env.VERCEL || env.VERCEL_ENV) {
    throw new Error("Smoke database access is restricted to non-Vercel CI.");
  }
  const testUrl = env.TEST_DATABASE_URL?.trim();
  const appUrl = env.DATABASE_URL?.trim();
  if (!testUrl || appUrl !== testUrl) {
    throw new Error("DATABASE_URL must exactly match the isolated TEST_DATABASE_URL.");
  }

  for (const alias of DATABASE_URL_ALIASES) {
    const value = env[alias]?.trim();
    if (value && value !== testUrl) {
      throw new Error("A database URL alias points somewhere other than TEST_DATABASE_URL.");
    }
  }
  if (PG_CONNECTION_OVERRIDES.some((name) => Boolean(env[name]?.trim()))) {
    throw new Error("PG connection overrides are forbidden for smoke tests.");
  }

  const target = assertTestDatabaseTarget({
    TEST_DATABASE_URL: testUrl,
    // This call validates the database's explicit test-only identity. The
    // writer's process-mode restriction is checked separately below.
    NODE_ENV: "test",
  });
  if (target.remote) {
    throw new Error("Write smoke tests require a loopback database, even with remote-test opt-in.");
  }
  return target;
}

/** Require an explicit opt-in before allowing the write smoke to resolve a DB. */
export function resolveWriteSmokeDatabaseTarget(
  env: SmokeEnvironment = process.env,
): TestDatabaseTarget {
  if (env.WRITE_SMOKE_TEST !== "1") {
    throw new Error("Write smoke requires WRITE_SMOKE_TEST=1.");
  }
  if (env.NODE_ENV === "production") {
    throw new Error("Write smoke is refused from a production process.");
  }
  return resolveCiSmokeDatabaseTarget(env);
}
