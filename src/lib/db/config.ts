/**
 * Runtime database configuration and explicit TLS policy.
 *
 * E-Vora uses an external PostgreSQL database in every runtime environment.
 * There is deliberately no embedded or fallback database: a missing, malformed
 * or unsupported DATABASE_URL (or missing/invalid TLS CA for remote hosts) must
 * fail closed instead of weakening transport security or selecting another store.
 *
 * Why SSL parameters are stripped from `connectionString`:
 * The installed `pg@8.23.0` / `pg-connection-string@2.14.1` parser merges parsed
 * URL properties on top of programmatic `Pool`/`Client` options via
 * `Object.assign({}, config, parse(config.connectionString))`. Any `ssl`,
 * `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, `uselibpqcompat`, or
 * `sslnegotiation` query parameter in `connectionString` overrides the explicit
 * `ssl` object passed to `new Pool(...)` / `new Client(...)`.
 *
 * To guarantee strict TLS verification that cannot be downgraded or clobbered
 * by URL parsing, `resolveDatabaseConnectionConfig()` parses a copy of the
 * validated URL, strips those SSL query parameters, and returns an explicit
 * `ssl` option alongside the sanitized `connectionString`.
 *
 * This module uses only Node built-ins and pure helpers so it can run safely in
 * startup checks and CLI tooling without opening a socket.
 */
import { X509Certificate } from "node:crypto";
import { isIP } from "node:net";
import { hasWhitespaceOrControl, isLoopbackHost } from "./test-database";

export { isLoopbackHost };

export const DATABASE_CA_CERT_ENV = "DATABASE_CA_CERT";

export type DatabaseConfigEnv = {
  readonly NODE_ENV?: string | undefined;
  readonly DATABASE_URL?: string | undefined;
  readonly DATABASE_CA_CERT?: string | undefined;
};

export type DatabaseTlsOptions = {
  readonly rejectUnauthorized: true;
  readonly ca: string;
  readonly minVersion: "TLSv1.2";
  /**
   * Set only when the target host is an IP literal. `pg@8.23.0` passes
   * `servername` to `tls.connect` only for DNS hostnames (`net.isIP(host) === 0`)
   * and omits both `servername` and `host` for IP literals — which causes Node's
   * `tls.connect({ socket })` to default `host` to `"localhost"`. Providing
   * `host` for IP literals keeps Node's default `checkServerIdentity` checking
   * the actual IP address instead of `"localhost"`.
   */
  readonly host?: string;
};

export type DatabaseConnectionConfig = {
  readonly connectionString: string;
  readonly ssl: false | DatabaseTlsOptions;
  readonly isLoopback: boolean;
};

const STRIPPED_URL_SSL_PARAMS = new Set([
  "ssl",
  "sslmode",
  "sslrootcert",
  "sslcert",
  "sslkey",
  "uselibpqcompat",
  "sslnegotiation",
]);

const PEM_CERT_BLOCK_PATTERN =
  /-----BEGIN CERTIFICATE-----\s[\s\S]*?\s-----END CERTIFICATE-----/g;

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

/**
 * Parse and strictly validate PEM-encoded CA certificate(s) from
 * `DATABASE_CA_CERT` without ever echoing raw secret/PEM material in errors.
 */
export function parseDatabaseCaCert(raw: string): string {
  const normalized = raw
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim();

  if (!normalized) {
    throw new Error(`${DATABASE_CA_CERT_ENV} must not be empty when set`);
  }

  if (/-----BEGIN [^-]*PRIVATE KEY-----/i.test(normalized)) {
    throw new Error(
      `${DATABASE_CA_CERT_ENV} must contain PEM CA certificate(s), not private keys`,
    );
  }

  const blocks = normalized.match(PEM_CERT_BLOCK_PATTERN) ?? [];
  const remainder = normalized.replace(PEM_CERT_BLOCK_PATTERN, "").trim();
  if (blocks.length === 0 || remainder !== "") {
    throw new Error(
      `${DATABASE_CA_CERT_ENV} must contain one or more valid PEM certificate blocks`,
    );
  }

  for (const block of blocks) {
    try {
      new X509Certificate(block);
    } catch {
      throw new Error(
        `${DATABASE_CA_CERT_ENV} contains an invalid X.509 PEM certificate`,
      );
    }
  }

  return blocks.join("\n");
}

function parseValidatedDatabaseUrl(
  env: DatabaseConfigEnv = process.env,
): { url: URL; raw: string } {
  const raw = env.DATABASE_URL?.trim();
  if (!raw) {
    throw new Error(
      "DATABASE_URL environment variable is not set — E-Vora has no embedded or fallback database",
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid connection URL");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(
      "DATABASE_URL must use the postgres:// or postgresql:// scheme",
    );
  }
  if (!url.hostname) {
    throw new Error("DATABASE_URL must include a database host");
  }
  if (url.hostname.includes("%") || hasWhitespaceOrControl(url.hostname)) {
    throw new Error("DATABASE_URL host is invalid");
  }
  if (!url.pathname || url.pathname === "/") {
    throw new Error("DATABASE_URL must include a database name");
  }

  // Do not let a URL with an ambiguous host query override silently select a
  // different server than the authority host.
  const hostLikeKeys = [...url.searchParams.keys()].filter((key) =>
    /^host/i.test(key),
  );
  if (hostLikeKeys.length > 0) {
    throw new Error(
      "DATABASE_URL must specify its host in the URL authority, not a host override",
    );
  }

  return { url, raw };
}

/**
 * Resolve and validate the runtime database URL as a normalized string.
 *
 * Runtime `pg.Pool` / `pg.Client` callers should prefer
 * {@link resolveDatabaseConnectionConfig} so URL SSL query parameters are
 * stripped and an explicit verified TLS object (`ca`, `rejectUnauthorized: true`)
 * is passed directly to `pg`.
 */
export function resolveDatabaseUrl(
  env: DatabaseConfigEnv = process.env,
): string {
  const { url, raw } = parseValidatedDatabaseUrl(env);

  if (!isLoopbackHost(url.hostname)) {
    const normalized = new URL(url.toString());
    normalized.searchParams.delete("ssl");
    normalized.searchParams.set("sslmode", "verify-full");
    return normalized.toString();
  }

  return raw;
}

/**
 * Build an explicit, fail-closed `pg` connection configuration:
 *
 * 1. Validates `DATABASE_URL` without echoing credentials or URL contents.
 * 2. Clones the URL and strips all SSL query parameters (`ssl`, `sslmode`,
 *    `sslrootcert`, `sslcert`, `sslkey`, `uselibpqcompat`, `sslnegotiation`)
 *    so `pg-connection-string` cannot replace the explicit `ssl` object.
 * 3. For any non-loopback host (including private RFC1918/link-local IPs and
 *    container hostnames — never treated as safe loopback), requires a valid
 *    PEM CA in `DATABASE_CA_CERT` and configures `rejectUnauthorized: true`
 *    while preserving Node's default `checkServerIdentity` hostname check.
 * 4. For loopback hosts (`localhost`, `localhost.localdomain`, `127.0.0.0/8`,
 *    `::1`), explicitly allows local plaintext development (`ssl: false`) when
 *    `DATABASE_CA_CERT` is unset, or enforces verified TLS if `DATABASE_CA_CERT`
 *    is configured. Setting `ssl` explicitly also prevents `PGSSLMODE` env
 *    overrides from changing driver behavior.
 */
export function resolveDatabaseConnectionConfig(
  env: DatabaseConfigEnv = process.env,
): DatabaseConnectionConfig {
  const { url } = parseValidatedDatabaseUrl(env);
  const sanitizedUrl = new URL(url.toString());

  for (const key of [...sanitizedUrl.searchParams.keys()]) {
    if (STRIPPED_URL_SSL_PARAMS.has(key.toLowerCase())) {
      sanitizedUrl.searchParams.delete(key);
    }
  }

  const normalizedHost = normalizeHostname(url.hostname);
  const loopback = isLoopbackHost(url.hostname);
  const rawCa = env.DATABASE_CA_CERT?.trim();
  const ca = rawCa ? parseDatabaseCaCert(rawCa) : undefined;

  if (!loopback) {
    if (!ca) {
      throw new Error(
        `${DATABASE_CA_CERT_ENV} is required with a valid PEM CA certificate for non-loopback PostgreSQL connections`,
      );
    }
    const tlsOptions: DatabaseTlsOptions = {
      rejectUnauthorized: true,
      ca,
      minVersion: "TLSv1.2",
      ...(isIP(normalizedHost) !== 0 ? { host: normalizedHost } : {}),
    };
    return {
      connectionString: sanitizedUrl.toString(),
      ssl: tlsOptions,
      isLoopback: false,
    };
  }

  if (ca) {
    const tlsOptions: DatabaseTlsOptions = {
      rejectUnauthorized: true,
      ca,
      minVersion: "TLSv1.2",
      ...(isIP(normalizedHost) !== 0 ? { host: normalizedHost } : {}),
    };
    return {
      connectionString: sanitizedUrl.toString(),
      ssl: tlsOptions,
      isLoopback: true,
    };
  }

  // Local development and CI Postgres services run on loopback without TLS.
  // Explicit `ssl: false` avoids `PGSSLMODE` env leakage while keeping remote
  // TLS guarantees strictly separated above.
  return {
    connectionString: sanitizedUrl.toString(),
    ssl: false,
    isLoopback: true,
  };
}

/** Validate database and TLS configuration without creating a pool or socket. */
export function assertDatabaseConfigured(
  env: DatabaseConfigEnv = process.env,
): void {
  resolveDatabaseConnectionConfig(env);
}
