import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = readFileSync("playwright.config.ts", "utf8");

test("Playwright cannot be pointed at a deployment or unmanaged server", () => {
  assert.match(config, /PW_BASE_URL overrides are disabled/);
  assert.match(config, /Playwright cannot run inside or against a Vercel deployment/);
  assert.match(config, /baseURL: "http:\/\/localhost:3100"/);
  assert.match(config, /reuseExistingServer: false/);
});

test("Playwright validates the local disposable test database before starting the app", () => {
  assert.match(config, /databaseUrl !== testUrl/);
  assert.match(config, /assertTestDatabaseTarget/);
  assert.match(config, /target\.remote/);
  assert.match(config, /webServerEnv\.DATABASE_URL = testDatabaseUrl/);
  assert.match(config, /"DRIZZLE_KIT_DATABASE_URL"/);
  assert.match(config, /VERIFY_DEPLOYMENT/);
  assert.match(config, /DISCOVER_DATABASE_HOST/);
});
