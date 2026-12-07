import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("scripts/verify-deployment.ts", "utf8");
// Comments explain the contract and may name a variable; only real code is
// scanned for leaked configuration.
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const code = stripComments(source);

test("the deployment probe runs the homepage's real data path", () => {
  for (const call of [
    "validateEnv()",
    "getCategoriesWithCounts()",
    "getMarketplaceHomeSections()",
    "getActivePublicPromos()",
  ]) {
    assert.equal(code.includes(call), true, `probe must call ${call}`);
  }
});

test("the deployment probe fails the deployment instead of reporting success", () => {
  assert.match(source, /process\.exit\(report\.ok \? 0 : 1\)/);
  assert.match(source, /--allow-empty-catalog/);
  assert.match(source, /failures\.push/);
});

test("the deployment probe never prints connection identity or credentials", () => {
  for (const forbidden of [
    "connectionString",
    "target.hostname",
    "target.pathname",
    "target.username",
    "target.password",
    "url.password",
    "error.message",
    "err.message",
    "stack",
    "console.log(report.failures.join",
  ]) {
    assert.equal(code.includes(forbidden), false, `probe must not print ${forbidden}`);
  }
  assert.match(code, /checks\.target = process\.env\.DATABASE_URL \? "configured \(details redacted\)" : "missing"/);
  assert.match(source, /function classify\(/);
  assert.match(source, /<database-url>/);
});

test("the prebuild hook is opt-in, fails closed, and blocks host discovery on Vercel", () => {
  const hook = readFileSync("scripts/prebuild-verify.mjs", "utf8");
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };

  assert.equal(pkg.scripts.prebuild, "node scripts/prebuild-verify.mjs");
  assert.equal(pkg.scripts.build, "next build");
  assert.match(hook, /VERIFY_DEPLOYMENT !== "1"/);
  assert.match(hook, /process\.exit\(0\)/);
  assert.match(hook, /database endpoint discovery is disabled on Vercel/);
  assert.match(hook, /process\.env\.VERCEL \|\| process\.env\.VERCEL_ENV/);
  assert.match(hook, /process\.exit\(result\.status \?\? 1\)/);
});

test("Production postbuild smoke is an explicit GET-only allowlist", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  assert.match(pkg.scripts.postbuild ?? "", /scripts\/production-read-smoke\.ts/);

  const smoke = stripComments(readFileSync("scripts/production-read-smoke.ts", "utf8"));
  assert.match(smoke, /SMOKE_DEPLOYMENT !== "1"/);
  assert.match(smoke, /VERCEL_ENV === "preview"/);
  assert.match(smoke, /method: "GET"/);
  assert.match(smoke, /READ_ONLY_API_PATHS/);
  assert.match(smoke, /home-market-hubs/);
  assert.doesNotMatch(smoke, /getDbClient|seedVerifiedUser|hashPassword|cleanup\(/);
  for (const forbidden of [
    "method: \"POST\"",
    "/api/auth/email/login",
    "/api/cart/items",
    "/api/checkout",
  ]) {
    assert.equal(smoke.includes(forbidden), false, `Production smoke must not contain ${forbidden}`);
  }

  const legacy = stripComments(readFileSync("scripts/postbuild-smoke.mjs", "utf8"));
  assert.match(legacy, /process\.exitCode = 1/);
  assert.doesNotMatch(legacy, /new Client|rejectUnauthorized|fetch\(/);
});

test("write smoke is separate and proves its CI/local-test gate before opening the DB", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  assert.match(pkg.scripts["test:write-smoke"] ?? "", /scripts\/smoke-runtime\.ts/);

  const smoke = stripComments(readFileSync("scripts/smoke-runtime.ts", "utf8"));
  const gate = smoke.indexOf("resolveWriteSmokeDatabaseTarget()");
  const database = smoke.indexOf("getDbClient()");
  const server = smoke.indexOf("require.resolve(\"next/dist/bin/next\")");
  assert.ok(gate >= 0 && gate < database && gate < server, "safety gate must run before DB/socket use");
  assert.match(smoke, /runtime-smoke refused/);

  const safety = stripComments(readFileSync("scripts/smoke-safety.ts", "utf8"));
  assert.match(safety, /WRITE_SMOKE_TEST !== "1"/);
  assert.match(safety, /env\.CI !== "true"/);
  assert.match(safety, /env\.VERCEL_ENV/);
  assert.match(safety, /DATABASE_URL must exactly match/);
  assert.match(safety, /target\.remote/);
});

test("runtime smoke output never echoes response bodies or database credentials", () => {
  const smoke = stripComments(readFileSync("scripts/smoke-runtime.ts", "utf8"));
  const db = stripComments(readFileSync("scripts/smoke-db.ts", "utf8"));
  for (const forbidden of [
    "console.log(result.text",
    "console.log(text",
    "connectionString: process.env.DATABASE_URL}",
  ]) {
    assert.equal(smoke.includes(forbidden), false, `must not print ${forbidden}`);
  }
  assert.match(smoke, /runtime-smoke \$\{JSON\.stringify/);
  assert.match(db, /Promise<boolean>/);
  assert.equal(db.includes("console.log"), false);
  assert.doesNotMatch(db, /rejectUnauthorized:\s*false/);
});
