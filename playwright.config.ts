import { defineConfig, devices } from "@playwright/test";
import { assertTestDatabaseTarget } from "./src/lib/db/test-database";

const inspectOnly = process.argv.some((argument) =>
  ["--list", "--help", "-h", "--version"].includes(argument),
);

function localTestUrl(): string | undefined {
  if (inspectOnly) return undefined;
  if (process.env.PW_BASE_URL) {
    throw new Error("PW_BASE_URL overrides are disabled; Playwright must start its own local server.");
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    throw new Error("Playwright cannot run inside or against a Vercel deployment.");
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!testUrl || databaseUrl !== testUrl) {
    throw new Error("Playwright requires DATABASE_URL to exactly match a local TEST_DATABASE_URL.");
  }

  const target = assertTestDatabaseTarget({
    TEST_DATABASE_URL: testUrl,
    NODE_ENV: "test",
  });
  if (target.remote) {
    throw new Error("Playwright is restricted to a loopback *_test database.");
  }
  return target.connectionString;
}

const testDatabaseUrl = localTestUrl();
const webServerEnv: Record<string, string> = {};
for (const [name, value] of Object.entries(process.env)) {
  if (typeof value === "string") webServerEnv[name] = value;
}
webServerEnv.APP_ORIGIN = "http://localhost:3100";
if (testDatabaseUrl) {
  webServerEnv.DATABASE_URL = testDatabaseUrl;
  webServerEnv.TEST_DATABASE_URL = testDatabaseUrl;
}
for (const name of [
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
  "VERIFY_DEPLOYMENT",
  "DISCOVER_DATABASE_HOST",
  "SMOKE_DEPLOYMENT",
  "WRITE_SMOKE_TEST",
  "ALLOW_REMOTE_TEST_DATABASE",
]) {
  delete webServerEnv[name];
}

export default defineConfig({
  testDir: "./e2e",
  reporter: process.env.CI ? "github" : "list",
  timeout: 30_000,
  globalTimeout: 20 * 60_000,
  use: {
    baseURL: "http://localhost:3100",
    // Deterministic drawer geometry; also exercises the reduced-motion path.
    reducedMotion: "reduce",
  },
  webServer: {
    command: "npm run build && npm run start -- --hostname 127.0.0.1 --port 3100",
    env: webServerEnv,
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 300_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
