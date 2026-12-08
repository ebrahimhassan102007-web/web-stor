/**
 * Preview runtime smoke suite covering:
 *  1. Negative path (missing CA): always runs in an isolated subprocess guarded
 *     by the no-network tripwire against a non-loopback host with
 *     DATABASE_CA_CERT absent, proving fail-closed before any socket opens.
 *  2. Positive path (real Preview DB connection): runs ONLY when both
 *     DATABASE_URL and DATABASE_CA_CERT are present in an isolated Preview
 *     environment for a non-loopback host; executes `SELECT 1 AS ok` and
 *     verifies TLS succeeds without SELF_SIGNED_CERT_IN_CHAIN. Reports SKIPPED
 *     when either variable is missing.
 *  3. Built server read-only Preview smoke: starts `next start` under
 *     VERCEL_ENV=preview without DB credentials and verifies fail-closed
 *     health + public pages + blocked Preview mutations.
 */
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Pool } from "pg";
import { resolveDatabaseConnectionConfig } from "../src/lib/db/config";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const root = process.cwd();
const port = Number(process.env.PREVIEW_RUNTIME_PORT ?? 4317);
const baseUrl = `http://127.0.0.1:${port}`;
const previewOrigin = `http://localhost:${port}`;
let currentCheck = "startup";

const DATABASE_ENV_NAMES = [
  "DATABASE_URL",
  "DATABASE_CA_CERT",
  "DRIZZLE_KIT_DATABASE_URL",
  "TEST_DATABASE_URL",
  "DIRECT_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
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

function previewEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    APP_ORIGIN: previewOrigin,
    SESSION_SECRET: "ci-preview-session-secret-not-used-in-production",
    AUTH_SECRET: "ci-preview-auth-secret-not-used-in-production",
    WALLET_TOPUP_WEBHOOK_SECRET:
      "ci-preview-webhook-secret-not-used-in-production-0001",
    TOTP_ENCRYPTION_KEY:
      "1111111111111111111111111111111111111111111111111111111111111111",
    TOTP_ENCRYPTION_KEY_ID: "ci-preview-totp",
    FULFILLMENT_ENCRYPTION_KEY:
      "2222222222222222222222222222222222222222222222222222222222222222",
    FULFILLMENT_ENCRYPTION_KEY_ID: "ci-preview-fulfillment",
    VAULT_MASTER_KEY:
      "3333333333333333333333333333333333333333333333333333333333333333",
    VAULT_MASTER_KEY_ID: "ci-preview-vault",
    NEXT_TELEMETRY_DISABLED: "1",
  };

  for (const name of DATABASE_ENV_NAMES) delete env[name];
  return env;
}

/**
 * 4.1 Negative path — Missing CA.
 * Runs in an isolated child process with DATABASE_CA_CERT removed from the
 * child env and network/DNS calls blocked by `tests/support/no-network.cjs`.
 */
async function runNegativeMissingCaTest(): Promise<"PASS"> {
  const tripwire = path.join(root, "tests", "support", "no-network.cjs");
  const childEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    NODE_OPTIONS: `--require ${tripwire}`,
  };
  for (const name of DATABASE_ENV_NAMES) delete childEnv[name];

  const probeScript = `
    import assert from "node:assert/strict";
    import dns from "node:dns";
    import net from "node:net";
    import tls from "node:tls";
    import { assertDatabaseConfigured, resolveDatabaseConnectionConfig } from "./src/lib/db/config";

    let networkCalls = 0;
    const origConnect = net.Socket.prototype.connect;
    const origTlsConnect = tls.connect;
    const origLookup = dns.lookup;
    net.Socket.prototype.connect = function (...args) {
      networkCalls += 1;
      return origConnect.apply(this, args);
    };
    tls.connect = function (...args) {
      networkCalls += 1;
      return origTlsConnect.apply(this, args);
    };
    dns.lookup = function (...args) {
      networkCalls += 1;
      return origLookup.apply(this, args);
    };

    const isolatedEnv = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://isolated_user:isolated_secret@db.example.invalid:5432/evora",
    };

    let configReturned = false;
    let thrownMessage = "";
    try {
      const cfg = resolveDatabaseConnectionConfig(isolatedEnv);
      configReturned = Boolean(cfg);
    } catch (error) {
      thrownMessage = error instanceof Error ? error.message : String(error);
    }

    assert.equal(configReturned, false, "no fallback configuration may be created");
    assert.match(thrownMessage, /CA.*required|required.*CA/i);
    assert.equal(thrownMessage.includes("isolated_secret"), false);
    assert.equal(thrownMessage.includes("db.example.invalid"), false);
    assert.throws(
      () => assertDatabaseConfigured(isolatedEnv),
      /CA.*required|required.*CA/i,
    );
    assert.equal(networkCalls, 0, "failure must occur before any socket or DNS call");
    console.log(JSON.stringify({ ok: true, networkCalls, fallbackCreated: configReturned }));
  `;

  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", probeScript],
    { cwd: root, env: childEnv, timeout: 60_000 },
  );

  assert.equal(
    stderr.includes("NETWORK_ATTEMPT"),
    false,
    "missing-CA failure must happen before opening a socket",
  );
  const parsed = JSON.parse(stdout.trim()) as {
    ok?: boolean;
    networkCalls?: number;
    fallbackCreated?: boolean;
  };
  assert.equal(parsed.ok, true);
  assert.equal(parsed.networkCalls, 0);
  assert.equal(parsed.fallbackCreated, false);

  console.log("negative path (missing CA): PASS");
  return "PASS";
}

/**
 * 4.2 Positive path — Real Preview database connection.
 * Runs only when DATABASE_URL and DATABASE_CA_CERT are both present in an
 * isolated Preview environment targeting a non-loopback PostgreSQL host.
 */
async function runPositivePreviewDbTest(): Promise<"PASS" | "SKIPPED"> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const databaseCaCert = process.env.DATABASE_CA_CERT?.trim();

  if (!databaseUrl || !databaseCaCert) {
    console.log(
      "SKIPPED: DATABASE_URL or DATABASE_CA_CERT is not configured in Preview.",
    );
    return "SKIPPED";
  }

  if (process.env.VERCEL_ENV !== "preview") {
    console.log(
      "SKIPPED: Preview positive path requires VERCEL_ENV=preview isolated from Production.",
    );
    return "SKIPPED";
  }

  const config = resolveDatabaseConnectionConfig({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: databaseUrl,
    DATABASE_CA_CERT: databaseCaCert,
  });

  if (config.isLoopback) {
    console.log(
      "SKIPPED: Preview positive path requires a non-loopback database host.",
    );
    return "SKIPPED";
  }

  if (config.ssl === false || !config.ssl.rejectUnauthorized || !config.ssl.ca) {
    throw new Error("Refusing Preview query without strict CA verification.");
  }

  const pool = new Pool({
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });

  try {
    const result = await pool.query<{ ok: number }>("SELECT 1 AS ok");
    assert.equal(result.rows[0]?.ok, 1, "expected SELECT 1 AS ok to return 1");
    console.log("positive path: connected (query succeeded)");
    return "PASS";
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    throw new Error(`positive path: connection failed (code=${code})`);
  } finally {
    await pool.end();
  }
}

async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(
        `Preview server exited before listening (code ${server.exitCode})`,
      );
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.status === 503) return;
      lastError = new Error(
        `Expected Preview health 503 while starting; received ${response.status}`,
      );
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(
    `Preview server did not become ready: ${lastError instanceof Error ? lastError.name : "timeout"}`,
  );
}

async function request(pathname: string, method = "GET"): Promise<Response> {
  return fetch(`${baseUrl}${pathname}`, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
}

async function stopServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null || server.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      server.kill("SIGKILL");
      resolve();
    }, 5_000);
    timer.unref();
    server.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    server.kill("SIGTERM");
  });
}

async function main(): Promise<void> {
  currentCheck = "negative-missing-ca";
  const negativeMissingCa = await runNegativeMissingCaTest();

  currentCheck = "positive-preview-db";
  const positivePreviewDb = await runPositivePreviewDbTest();

  currentCheck = "preview-http-startup";
  const env = previewEnvironment();
  assert.equal(env.VERCEL_ENV, "preview");
  for (const name of DATABASE_ENV_NAMES) {
    assert.equal(env[name], undefined, `${name} must not reach the Preview process`);
  }

  const server = spawn(
    process.execPath,
    [
      require.resolve("next/dist/bin/next"),
      "start",
      "--hostname",
      "0.0.0.0",
      "--port",
      String(port),
    ],
    { env, stdio: "inherit" },
  );

  try {
    await waitForServer(server);
    currentCheck = "health";

    const health = await request("/api/health");
    assert.equal(
      health.status,
      503,
      "Preview health must fail closed without DATABASE_URL",
    );
    const healthBody = (await health.json()) as {
      data?: { database?: string; environment?: string };
    };
    assert.equal(healthBody.data?.database, "unavailable");
    assert.equal(healthBody.data?.environment, "preview");

    currentCheck = "homepage";
    const homepage = await request("/");
    assert.equal(
      homepage.status,
      200,
      "homepage remains available without a database",
    );
    const homepageHtml = await homepage.text();
    assert.match(homepageHtml, /data-testid="home-market-hubs"/);

    currentCheck = "public-market-routes";
    for (const pathname of ["/markets", "/markets/gaming"]) {
      const response = await request(pathname);
      assert.equal(
        response.status,
        200,
        `${pathname} remains available without a database`,
      );
    }

    currentCheck = "sitemap";
    const sitemap = await request("/sitemap.xml");
    assert.equal(
      sitemap.status,
      200,
      "the public sitemap remains available without a database",
    );
    const sitemapXml = await sitemap.text();
    assert.ok(sitemapXml.includes(`${previewOrigin}/markets/gaming`));
    assert.ok(
      !sitemapXml.includes("support-bot"),
      "noindex pages must stay out of the sitemap",
    );
    assert.ok(
      !sitemapXml.includes("/account") && !sitemapXml.includes("/checkout"),
    );

    currentCheck = "robots";
    const robots = await request("/robots.txt");
    assert.equal(
      robots.status,
      200,
      "robots.txt remains available without a database",
    );
    const robotsText = await robots.text();
    assert.ok(robotsText.includes(`Sitemap: ${previewOrigin}/sitemap.xml`));

    currentCheck = "product-jsonld";
    const product = await request("/products/chatgpt-pro-1mo");
    assert.equal(
      product.status,
      200,
      "a read-only preview product page remains renderable",
    );
    const productHtml = await product.text();
    const cspNonce = /'nonce-([^']+)'/.exec(
      product.headers.get("content-security-policy") ?? "",
    )?.[1];
    assert.ok(cspNonce, "the page response includes its per-request CSP nonce");
    assert.ok(
      productHtml.includes(`nonce="${cspNonce}"`),
      "JSON-LD scripts carry the CSP nonce",
    );
    const structuredData = [
      ...productHtml.matchAll(
        /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ].map((match) => JSON.parse(match[1] ?? "null") as Record<string, unknown>);
    const productStructuredData = structuredData.find(
      (value) => value["@type"] === "Product",
    );
    assert.ok(
      productStructuredData,
      "the product page emits Product JSON-LD",
    );
    assert.ok(
      structuredData.some((value) => value["@type"] === "BreadcrumbList"),
    );
    assert.ok(!("offers" in productStructuredData));
    assert.ok(!("aggregateRating" in productStructuredData));

    currentCheck = "preview-write-blocks";
    const blockedRequests = [
      ["POST", "/api/auth/email/register"],
      ["GET", "/api/auth/google/start"],
      ["HEAD", "/api/auth/google/callback"],
    ] as const;
    for (const [method, pathname] of blockedRequests) {
      const response = await request(pathname, method);
      assert.equal(
        response.status,
        503,
        `${method} ${pathname} must be blocked in Preview`,
      );
      assert.equal(
        response.headers.get("x-evora-preview-safety"),
        "read-only",
      );
    }

    console.log(
      JSON.stringify({
        ok: true,
        environment: "preview",
        negativeMissingCa,
        positivePreviewDb,
        databaseUrlPresent: Boolean(process.env.DATABASE_URL?.trim()),
        health: 503,
        homepage: "200",
        publicMarketRoutes: "200",
        blockedWrites: blockedRequests.map(
          ([method, pathname]) => `${method} ${pathname}:503`,
        ),
      }),
    );
  } finally {
    await stopServer(server);
  }
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(
    `preview-runtime-smoke failed (${name}, stage=${currentCheck})`,
  );
  process.exitCode = 1;
});
