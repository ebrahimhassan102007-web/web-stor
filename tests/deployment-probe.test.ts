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
  // The point of the probe is that it exercises what a visitor hits, not a
  // synthetic `select 1`: it must call the same catalogue functions the
  // homepage awaits, plus environment validation.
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
  // A probe that prints a problem and exits 0 is worse than no probe.
  assert.match(source, /process\.exit\(report\.ok \? 0 : 1\)/);
  // Empty catalogue is a failure unless the operator explicitly opts out.
  assert.match(source, /--allow-empty-catalog/);
  assert.match(source, /failures\.push/);
});

test("the deployment probe never prints configuration or credentials", () => {
  for (const forbidden of [
    "connectionString",
    "error.message",
    "err.message",
    "stack",
    "console.log(report.failures.join",
    // The endpoint (`role@host:port/database`) is configuration and naming it is
    // what makes a stale DATABASE_URL visible; the credential half of the URL may
    // never be read out, so those accesses are banned outright.
    "url.password",
    "target.password",
  ]) {
    assert.equal(code.includes(forbidden), false, `probe must not print ${forbidden}`);
  }
  // Errors are reduced to a coarse label before they reach the log, and the
  // driver text that survives is scrubbed of anything URL-shaped.
  assert.match(source, /function classify\(/);
  assert.match(source, /<database-url>/);
});

test("the prebuild hook is opt-in and fails closed", () => {
  const hook = readFileSync("scripts/prebuild-verify.mjs", "utf8");
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };

  // npm runs prebuild before build on every path, which is why the probe lives
  // there: a custom Vercel Build Command is ignored for API-created deployments.
  assert.equal(pkg.scripts.prebuild, "node scripts/prebuild-verify.mjs");
  assert.equal(pkg.scripts.build, "next build");

  // Without the flag the hook must not touch the database or fail the build.
  assert.match(hook, /VERIFY_DEPLOYMENT !== "1"/);
  assert.match(hook, /process\.exit\(0\)/);
  // With the flag, a probe failure must fail the build.
  assert.match(hook, /process\.exit\(result\.status \?\? 1\)/);
});

test("a deployment verifies its own HTTP surface after the build", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  // `postbuild` is the only hook that runs after `next build` has produced the
  // server, so it is where a request-level check can actually happen.
  assert.match(pkg.scripts.postbuild ?? "", /scripts\/smoke-runtime\.ts/);

  const smoke = stripComments(readFileSync("scripts/smoke-runtime.ts", "utf8"));
  // Opt-in: an ordinary local `npm run build` must not start a server.
  assert.match(smoke, /SMOKE_DEPLOYMENT !== "1"/);
  // It drives the real server over HTTP, not an in-process import.
  assert.match(smoke, /require\.resolve\("next\/dist\/bin\/next"\)/);
  assert.match(smoke, /"start", "-p"/);
  for (const path of ['"/products"', '"/login"', '"/cart"', '"/checkout"', '"/api/health"']) {
    assert.ok(smoke.includes(path), `smoke run must cover ${path}`);
  }
  // Both route mutations are exercised, with the CSRF token the app requires.
  assert.match(smoke, /\/api\/auth\/email\/login/);
  assert.match(smoke, /\/api\/cart\/items/);
  assert.match(smoke, /x-csrf-token/);
  // A deliberate refusal is not a failure; only an unhandled error is.
  assert.match(smoke, /CHECKOUT_DISABLED/);
  // The run deletes the account and the carts it created, and a failed
  // cleanup is a failure of the run, never a silent success.
  assert.match(smoke, /db\.cleanup\(smokeUserId, \[\.\.\.seenCartIds\]\)/);
  assert.match(smoke, /if \(!cleaned\.ok\) failures\.push/);
  // Checkout must be refused before any database connection is opened.
  assert.match(smoke, /checkCheckoutPolicy\(/);
});

test("the runtime smoke run never echoes credentials or response bodies", () => {
  const smoke = stripComments(readFileSync("scripts/smoke-runtime.ts", "utf8"));
  const db = stripComments(readFileSync("scripts/smoke-db.ts", "utf8"));

  for (const forbidden of ["console.log(result.text", "console.log(text", "connectionString: process.env.DATABASE_URL}\""]) {
    assert.equal(smoke.includes(forbidden), false, `must not print ${forbidden}`);
  }
  // Only status codes and error codes leave the process.
  assert.match(smoke, /runtime-smoke \$\{JSON\.stringify/);
  // The database helper reports a structured result, never a row or a URL.
  assert.match(db, /Promise<SeedResult>/);
  assert.match(db, /Promise<CleanupResult>/);
  assert.equal(db.includes("console.log"), false);
  // TLS is verified: the smoke database connection never disables certificate checks.
  assert.equal(db.includes("rejectUnauthorized: false"), false);
  assert.match(db, /resolveSmokeDatabase\(/);
});
