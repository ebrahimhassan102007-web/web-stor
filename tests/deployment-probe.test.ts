import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("scripts/verify-deployment.ts", "utf8");
// Comments explain the contract and may name a variable; only real code is
// scanned for leaked configuration.
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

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
    "process.env.DATABASE_URL",
    "connectionString",
    "error.message",
    "err.message",
    "stack",
    "console.log(report.failures.join",
  ]) {
    assert.equal(code.includes(forbidden), false, `probe must not print ${forbidden}`);
  }
  // Errors are reduced to a coarse label before they reach the log.
  assert.match(source, /function classify\(/);
});
