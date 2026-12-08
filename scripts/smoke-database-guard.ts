/**
 * Pure safety rules for the runtime smoke test's database connection.
 *
 * The smoke test writes rows (a synthetic account, a cart, a session) and then
 * deletes them. It must therefore never connect to a database that was not
 * explicitly approved for that purpose. These rules are evaluated before any
 * socket is opened and never return or print the connection string:
 *
 *  1. Refused outright when `VERCEL_ENV=production`.
 *  2. `CHECKOUT_MODE` must be exactly `disabled`. A demo checkout would create
 *     orders and wallet rows that the cleanup cannot remove.
 *  3. `DATABASE_URL` must target a `host:port/database` that appears exactly in
 *     `SMOKE_DATABASE_ALLOWLIST` (comma-separated, no wildcards).
 *  4. TLS is always verified (`rejectUnauthorized: true`). Connection strings
 *     that ask for no TLS (`disable`, `allow`, `prefer`) are refused.
 *
 * Kept free of `server-only` so the unit tests can exercise the real rules.
 */

export type SmokeDatabaseEnv = {
  readonly DATABASE_URL?: string | undefined;
  readonly SMOKE_DATABASE_ALLOWLIST?: string | undefined;
  readonly VERCEL_ENV?: string | undefined;
  readonly CHECKOUT_MODE?: string | undefined;
};

export type SmokeDatabaseTarget = {
  readonly ok: true;
  /** Connection string with `sslmode` removed: TLS is configured via `ssl`. */
  readonly connectionString: string;
  readonly ssl: { readonly rejectUnauthorized: true };
  /** Database name only. Host and credentials are never reported. */
  readonly databaseName: string;
};

export type SmokeDatabaseRejection = {
  readonly ok: false;
  readonly reason: string;
};

export type SmokeDatabaseResolution = SmokeDatabaseTarget | SmokeDatabaseRejection;

const ENTRY_PATTERN = /^[a-z0-9.-]{1,253}:\d{1,5}\/[A-Za-z0-9_-]{1,63}$/;
const WEAK_SSL_MODES = new Set(["disable", "allow", "prefer"]);

function reject(reason: string): SmokeDatabaseRejection {
  return { ok: false, reason };
}

/** The checkout policy the smoke test requires, independent of the database. */
export function checkCheckoutPolicy(env: SmokeDatabaseEnv): SmokeDatabaseRejection | null {
  if (env.CHECKOUT_MODE?.trim() !== "disabled") {
    return reject("CHECKOUT_MODE must be exactly 'disabled' for the smoke test (a demo checkout writes rows that cleanup cannot remove).");
  }
  return null;
}

/** Parses `SMOKE_DATABASE_ALLOWLIST`, failing closed on any malformed entry. */
export function parseSmokeAllowlist(raw: string | undefined): { ok: true; entries: Set<string> } | SmokeDatabaseRejection {
  const parts = (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return reject("SMOKE_DATABASE_ALLOWLIST is empty: list the approved 'host:port/database' target explicitly.");
  }
  const entries = new Set<string>();
  for (const part of parts) {
    if (!ENTRY_PATTERN.test(part)) {
      return reject("SMOKE_DATABASE_ALLOWLIST entries must be exact 'host:port/database' values (no wildcards or credentials).");
    }
    const [hostPort = "", databaseName = ""] = part.split("/");
    entries.add(`${hostPort.toLowerCase()}/${databaseName}`);
  }
  return { ok: true, entries };
}

/**
 * Decides whether the smoke test may connect with `DATABASE_URL`. Pure: never
 * opens a connection, never echoes the URL or its host.
 */
export function resolveSmokeDatabase(env: SmokeDatabaseEnv): SmokeDatabaseResolution {
  if (env.VERCEL_ENV === "production") {
    return reject("Refused: the smoke test never runs against a production deployment (VERCEL_ENV=production).");
  }

  const checkout = checkCheckoutPolicy(env);
  if (checkout) return checkout;

  const allowlist = parseSmokeAllowlist(env.SMOKE_DATABASE_ALLOWLIST);
  if (!allowlist.ok) return allowlist;

  const raw = env.DATABASE_URL?.trim();
  if (!raw) return reject("DATABASE_URL is not set.");

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return reject("DATABASE_URL is not a valid connection URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return reject("DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }

  const sslMode = url.searchParams.get("sslmode")?.trim().toLowerCase();
  if (sslMode !== undefined && WEAK_SSL_MODES.has(sslMode)) {
    return reject(`DATABASE_URL requests sslmode=${sslMode}; the smoke test requires verified TLS.`);
  }

  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!databaseName) return reject("DATABASE_URL must include a database name.");

  const host = url.hostname.toLowerCase();
  const port = url.port || "5432";
  const target = `${host}:${port}/${databaseName}`;
  if (!allowlist.entries.has(target)) {
    return reject("DATABASE_URL does not match SMOKE_DATABASE_ALLOWLIST; refusing to connect.");
  }

  url.searchParams.delete("sslmode");
  return {
    ok: true,
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true },
    databaseName,
  };
}
