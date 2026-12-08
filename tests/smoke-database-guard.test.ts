import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { checkCheckoutPolicy, parseSmokeAllowlist, resolveSmokeDatabase } from "../scripts/smoke-database-guard";
import { securityGrowthFailures } from "../scripts/smoke-db";

const ZERO = { threatEvents: 0, bans: 0, auditLog: 0 };

test("a clean run with unchanged security counts passes", () => {
  const same = { threatEvents: 3, bans: 1, auditLog: 4 };
  assert.deepEqual(securityGrowthFailures(same, { ...same }), []);
});

test("any new threat event, ban or audit row fails the run, reported by count only", () => {
  const failures = securityGrowthFailures(ZERO, { threatEvents: 2, bans: 1, auditLog: 3 });
  assert.equal(failures.length, 3);
  assert.match(failures[0]!, /security_threat_events gained 2 row/);
  assert.match(failures[1]!, /security_bans gained 1 row/);
  assert.match(failures[2]!, /security_audit_log gained 3 row/);
  // Counts only: no keys, identifiers or addresses appear in the message.
  for (const message of failures) assert.doesNotMatch(message, /[0-9a-f]{8}-|\d+\.\d+\.\d+\.\d+|fingerprint|ip:/i);
});

test("an unreadable security footprint fails closed", () => {
  assert.equal(securityGrowthFailures(null, ZERO).length, 1);
  assert.equal(securityGrowthFailures(ZERO, null).length, 1);
});

test("a count that goes down is not reported as growth (the run never deletes these rows)", () => {
  assert.deepEqual(
    securityGrowthFailures({ threatEvents: 5, bans: 2, auditLog: 9 }, { threatEvents: 4, bans: 2, auditLog: 9 }),
    [],
  );
});

const GOOD_URL = "postgresql://smoke_user:not-a-real-secret@db.preview.example.test:5432/evora_preview_test";
const GOOD_ENV = {
  DATABASE_URL: GOOD_URL,
  SMOKE_DATABASE_ALLOWLIST: "db.preview.example.test:5432/evora_preview_test",
  CHECKOUT_MODE: "disabled",
  VERCEL_ENV: "preview",
};

test("accepts an allowlisted target with checkout disabled and verified TLS", () => {
  const result = resolveSmokeDatabase(GOOD_ENV);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.ssl, { rejectUnauthorized: true });
  assert.equal(result.databaseName, "evora_preview_test");
  assert.doesNotMatch(result.connectionString, /sslmode/);
});

test("never accepts rejectUnauthorized=false, whatever the URL asks for", () => {
  for (const sslmode of ["require", "verify-full", "verify-ca", "no-verify"]) {
    const result = resolveSmokeDatabase({ ...GOOD_ENV, DATABASE_URL: `${GOOD_URL}?sslmode=${sslmode}` });
    if (result.ok) assert.equal(result.ssl.rejectUnauthorized, true, sslmode);
  }
});

test("refuses sslmode values that skip or weaken TLS", () => {
  for (const sslmode of ["disable", "allow", "prefer", "DISABLE"]) {
    const result = resolveSmokeDatabase({ ...GOOD_ENV, DATABASE_URL: `${GOOD_URL}?sslmode=${sslmode}` });
    assert.equal(result.ok, false, sslmode);
  }
});

test("refuses every run when VERCEL_ENV is production", () => {
  const result = resolveSmokeDatabase({ ...GOOD_ENV, VERCEL_ENV: "production" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /production/);
});

test("requires CHECKOUT_MODE to be exactly 'disabled'", () => {
  for (const mode of [undefined, "", "demo", "Disabled", "off"]) {
    assert.notEqual(checkCheckoutPolicy({ CHECKOUT_MODE: mode }), null, String(mode));
    assert.equal(resolveSmokeDatabase({ ...GOOD_ENV, CHECKOUT_MODE: mode }).ok, false, String(mode));
  }
  assert.equal(checkCheckoutPolicy({ CHECKOUT_MODE: " disabled " }), null);
});

test("refuses a database that is not in the allowlist", () => {
  const otherDatabase = resolveSmokeDatabase({
    ...GOOD_ENV,
    DATABASE_URL: "postgresql://u:p@db.preview.example.test:5432/evora",
  });
  assert.equal(otherDatabase.ok, false);
  const otherHost = resolveSmokeDatabase({
    ...GOOD_ENV,
    DATABASE_URL: "postgresql://u:p@db.production.example.test:5432/evora_preview_test",
  });
  assert.equal(otherHost.ok, false);
  const otherPort = resolveSmokeDatabase({
    ...GOOD_ENV,
    DATABASE_URL: "postgresql://u:p@db.preview.example.test:6543/evora_preview_test",
  });
  assert.equal(otherPort.ok, false);
});

test("an empty or missing allowlist fails closed", () => {
  for (const allowlist of [undefined, "", " , ,"]) {
    const result = resolveSmokeDatabase({ ...GOOD_ENV, SMOKE_DATABASE_ALLOWLIST: allowlist });
    assert.equal(result.ok, false, String(allowlist));
  }
});

test("allowlist entries must be exact: no wildcards, no credentials, no paths", () => {
  for (const entry of ["*", "*.example.test:5432/evora_preview_test", "host:5432/*", "u:p@host:5432/db", "host/evora_preview_test", "host:5432/db/extra"]) {
    assert.equal(parseSmokeAllowlist(entry).ok, false, entry);
  }
});

test("host comparison is case-insensitive but database name is exact", () => {
  const upper = resolveSmokeDatabase({
    ...GOOD_ENV,
    DATABASE_URL: "postgresql://u:p@DB.Preview.Example.Test:5432/evora_preview_test",
  });
  assert.equal(upper.ok, true);
  const wrongCase = resolveSmokeDatabase({
    ...GOOD_ENV,
    DATABASE_URL: "postgresql://u:p@db.preview.example.test:5432/Evora_Preview_Test",
  });
  assert.equal(wrongCase.ok, false);
});

test("rejection reasons never echo the connection string or host", () => {
  const secret = "s3cr3t-pass-value";
  const host = "db.production.example.test";
  const cases = [
    { ...GOOD_ENV, DATABASE_URL: `postgresql://u:${secret}@${host}:5432/evora`, VERCEL_ENV: "preview" },
    { ...GOOD_ENV, DATABASE_URL: `postgresql://u:${secret}@${host}:5432/evora_preview_test` },
    { ...GOOD_ENV, DATABASE_URL: `not a url ${secret}` },
    { ...GOOD_ENV, DATABASE_URL: `mysql://u:${secret}@${host}/evora_preview_test` },
  ];
  for (const env of cases) {
    const result = resolveSmokeDatabase(env);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.doesNotMatch(result.reason, new RegExp(secret));
      assert.doesNotMatch(result.reason, new RegExp(host));
    }
  }
});

test("a successful resolution exposes only the database name, not the host", () => {
  const result = resolveSmokeDatabase(GOOD_ENV);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(Object.keys(result).includes("host"), false);
    assert.equal(result.databaseName, "evora_preview_test");
  }
});

test("no script anywhere disables certificate verification", () => {
  // Regression guard: an unreferenced script once carried rejectUnauthorized:false
  // against DATABASE_URL, and the operator probe did the same. There are no
  // exceptions: any script that turns verification off must fail here.
  const dir = path.join(process.cwd(), "scripts");
  const offenders = readdirSync(dir)
    .filter((name) => /\.(ts|mts|mjs|js|cjs)$/.test(name))
    .filter((name) => {
      const source = readFileSync(path.join(dir, name), "utf8");
      return (
        /rejectUnauthorized["']?\s*:\s*false/.test(source) ||
        /NODE_TLS_REJECT_UNAUTHORIZED\s*[=:]\s*["']?0/.test(source) ||
        /sslmode\s*=\s*no-verify/i.test(source)
      );
    });
  assert.deepEqual(offenders, []);
});

test("the operator discovery probe verifies certificates on every connection", () => {
  const source = readFileSync(path.join(process.cwd(), "scripts", "discover-database-host.ts"), "utf8");
  // Every TLS option object must set rejectUnauthorized: true. Two Pool
  // constructions exist (probe and tenant check), so both must be present.
  const trueCount = (source.match(/rejectUnauthorized:\s*true/g) ?? []).length;
  assert.ok(trueCount >= 1, "tlsOptions must set rejectUnauthorized: true");
  assert.equal(/rejectUnauthorized:\s*false/.test(source), false);
  assert.match(source, /ssl: tlsOptions\(candidate\.sni\)/);
  assert.match(source, /ssl: tlsOptions\(\)/);
});
