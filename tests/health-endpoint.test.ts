import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync("src/app/api/health/route.ts", "utf8");
// Comments explain the contract and may name a variable; only real code is
// scanned for leaked configuration.
const code = route
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

test("the health probe never leaks configuration or credentials", () => {
  // It answers "can this deployment serve traffic", not "what is it connected
  // to": no host, database name, user, URL or secret may appear in the body.
  for (const forbidden of [
    "DATABASE_URL",
    "process.env.DATABASE_URL",
    "connectionString",
    "hostname",
    "password",
    "SESSION_SECRET",
    "stack",
    "err.message",
    "error.message",
  ]) {
    assert.equal(code.includes(forbidden), false, `health route must not expose ${forbidden}`);
  }

  // Errors are reported as a short, coarse code only.
  assert.match(route, /\.code/);
  assert.match(route, /slice\(0, 8\)/);
});

test("the health probe reports a failing database as 503, not as success", () => {
  assert.match(route, /await db\.execute\(sql`select 1`\)/);
  assert.match(route, /database = "unavailable"/);
  assert.match(route, /status: database === "ok" \? 200 : 503/);
  // Never cached: a cached probe would hide a broken deployment.
  assert.match(route, /export const dynamic = "force-dynamic"/);
});
