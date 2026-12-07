/**
 * Exercise the built app under real Vercel Preview conditions without any
 * database credential. This is intentionally separate from the PostgreSQL
 * Playwright suite: it proves the safety boundary cannot depend on the CI DB.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const port = Number(process.env.PREVIEW_RUNTIME_PORT ?? 4317);
const baseUrl = `http://127.0.0.1:${port}`;
const previewOrigin = `http://localhost:${port}`;
const DATABASE_ENV_NAMES = [
  "DATABASE_URL",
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
    WALLET_TOPUP_WEBHOOK_SECRET: "ci-preview-webhook-secret-not-used-in-production-0001",
    TOTP_ENCRYPTION_KEY: "1111111111111111111111111111111111111111111111111111111111111111",
    TOTP_ENCRYPTION_KEY_ID: "ci-preview-totp",
    FULFILLMENT_ENCRYPTION_KEY: "2222222222222222222222222222222222222222222222222222222222222222",
    FULFILLMENT_ENCRYPTION_KEY_ID: "ci-preview-fulfillment",
    VAULT_MASTER_KEY: "3333333333333333333333333333333333333333333333333333333333333333",
    VAULT_MASTER_KEY_ID: "ci-preview-vault",
    NEXT_TELEMETRY_DISABLED: "1",
  };

  for (const name of DATABASE_ENV_NAMES) delete env[name];
  return env;
}

async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Preview server exited before listening (code ${server.exitCode})`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.status === 503) return;
      lastError = new Error(`Expected Preview health 503 while starting; received ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Preview server did not become ready: ${lastError instanceof Error ? lastError.name : "timeout"}`);
}

async function request(path: string, method = "GET"): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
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
  const env = previewEnvironment();
  assert.equal(env.VERCEL_ENV, "preview");
  for (const name of DATABASE_ENV_NAMES) {
    assert.equal(env[name], undefined, `${name} must not reach the Preview process`);
  }

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "--hostname", "0.0.0.0", "--port", String(port)],
    { env, stdio: "inherit" },
  );

  try {
    await waitForServer(server);

    const health = await request("/api/health");
    assert.equal(health.status, 503, "Preview health must fail closed without DATABASE_URL");
    const healthBody = await health.json() as { data?: { database?: string; environment?: string } };
    assert.equal(healthBody.data?.database, "unavailable");
    assert.equal(healthBody.data?.environment, "preview");

    const homepage = await request("/");
    assert.equal(homepage.status, 200, "homepage remains available without a database");
    const homepageHtml = await homepage.text();
    assert.match(homepageHtml, /data-testid="home-market-hubs"/);

    for (const pathname of ["/markets", "/markets/gaming"]) {
      const response = await request(pathname);
      assert.equal(response.status, 200, `${pathname} remains available without a database`);
    }

    const blockedRequests = [
      ["POST", "/api/auth/email/register"],
      ["GET", "/api/auth/google/start"],
      ["HEAD", "/api/auth/google/callback"],
    ] as const;
    for (const [method, pathname] of blockedRequests) {
      const response = await request(pathname, method);
      assert.equal(response.status, 503, `${method} ${pathname} must be blocked in Preview`);
      assert.equal(response.headers.get("x-evora-preview-safety"), "read-only");
    }

    console.log(JSON.stringify({
      ok: true,
      environment: "preview",
      databaseUrlPresent: false,
      health: 503,
      homepage: "200",
      publicMarketRoutes: "200",
      blockedWrites: blockedRequests.map(([method, pathname]) => `${method} ${pathname}:503`),
    }));
  } finally {
    await stopServer(server);
  }
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(`preview-runtime-smoke failed (${name})`);
  process.exitCode = 1;
});
