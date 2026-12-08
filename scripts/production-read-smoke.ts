/**
 * Read-only runtime smoke for the built application.
 *
 * Vercel's SMOKE_DEPLOYMENT flag may be shared across environments, so this
 * file never sends a mutation and never calls the GET routes that update
 * sessions or schedule hygiene. A separate CI-only writer lives in
 * `smoke-runtime.ts` and refuses every non-local, non-test target before the
 * PostgreSQL driver is loaded.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { assertDatabaseConfigured } from "../src/lib/db/config";
import { resolveCiSmokeDatabaseTarget } from "./smoke-safety";

const require = createRequire(import.meta.url);
const PORT = Number(process.env.SMOKE_PORT ?? 4311);
const BASE = `http://127.0.0.1:${PORT}`;
const READ_ONLY_PAGES = [
  "/",
  "/markets",
  "/markets/gaming",
  "/products",
  "/offers",
  "/login",
  "/register",
  "/faq",
] as const;
const READ_ONLY_API_PATHS = new Set([
  "/api/health",
  "/api/catalog/omnibox",
]);

async function get(path: string): Promise<Response> {
  const target = new URL(path, BASE);
  if (target.origin !== BASE) throw new Error("Smoke requests must stay on the local server.");
  if (target.pathname.startsWith("/api/") && !READ_ONLY_API_PATHS.has(target.pathname)) {
    throw new Error("The read smoke attempted an API path outside its allowlist.");
  }
  if (["/cart", "/checkout", "/api/cart", "/api/auth/session"].includes(target.pathname)) {
    throw new Error("The read smoke attempted a path with known side effects.");
  }
  return fetch(target, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
}

async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 120_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("server exited before listening");
    try {
      const response = await get("/api/health");
      if (response.status === 200 || response.status >= 500) return;
      lastError = new Error(`unexpected health status ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }
  throw new Error(lastError instanceof Error ? lastError.name : "server readiness timeout");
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

async function main(): Promise<number> {
  if (process.env.VERCEL_ENV === "preview") {
    console.log("production-read-smoke skipped (Preview is checked without DB credentials)");
    return 0;
  }
  if (process.env.SMOKE_DEPLOYMENT !== "1") {
    console.log("production-read-smoke skipped (explicit opt-in is not enabled)");
    return 0;
  }

  try {
    // Validate without opening a socket. The application uses the same strict
    // TLS + required CA policy for all non-loopback PostgreSQL targets.
    assertDatabaseConfigured();
    // A CI build is only permitted to smoke the disposable local *_test DB.
    // Vercel Production instead uses its configured application DB, read-only.
    if (!process.env.VERCEL_ENV && process.env.CI === "true") {
      resolveCiSmokeDatabaseTarget();
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "UnsafeSmokeEnvironment";
    console.error(`production-read-smoke refused (${name})`);
    return 1;
  }

  const serverEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
  };
  for (const name of [
    "TEST_DATABASE_URL",
    "DRIZZLE_KIT_DATABASE_URL",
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
    "SMOKE_DEPLOYMENT",
    "WRITE_SMOKE_TEST",
  ]) {
    delete serverEnv[name];
  }

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "-p", String(PORT)],
    { env: serverEnv, stdio: "ignore" },
  );
  const results: Record<string, number | string> = {};
  const failures: string[] = [];

  try {
    await waitForServer(server);

    for (const path of READ_ONLY_PAGES) {
      const response = await get(path);
      results[path] = response.status;
      if (response.status >= 400) failures.push(`${path} -> ${response.status}`);
      if (path === "/") {
        const html = await response.text();
        if (response.status === 200 && !html.includes('data-testid="home-market-hubs"')) {
          failures.push("homepage market-hubs marker missing");
        }
      } else {
        await response.body?.cancel();
      }
    }

    const health = await get("/api/health");
    results["/api/health"] = health.status;
    if (health.status !== 200) failures.push(`/api/health -> ${health.status}`);
    await health.body?.cancel();

    const catalog = await get("/api/catalog/omnibox?q=key");
    results["/api/catalog/omnibox"] = catalog.status;
    if (catalog.status !== 200) {
      failures.push(`/api/catalog/omnibox -> ${catalog.status}`);
      await catalog.body?.cancel();
    } else {
      const payload = await catalog.json() as { data?: { products?: Array<{ slug?: unknown }> } };
      const slug = payload.data?.products?.[0]?.slug;
      if (typeof slug !== "string" || !/^[a-z0-9-]+$/i.test(slug)) {
        failures.push("catalogue returned no safe product slug");
      } else {
        const product = await get(`/products/${slug}`);
        results["/products/[slug]"] = product.status;
        if (product.status >= 400) failures.push(`/products/[slug] -> ${product.status}`);
        await product.body?.cancel();
      }
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "UnknownError";
    failures.push(`read-smoke error: ${name}`);
  } finally {
    await stopServer(server);
  }

  const report = { ok: failures.length === 0, mode: "GET-only", results, failures };
  console.log(`production-read-smoke ${JSON.stringify(report)}`);
  return report.ok ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "UnknownError";
    console.error(`production-read-smoke failed (${name})`);
    process.exit(1);
  });
