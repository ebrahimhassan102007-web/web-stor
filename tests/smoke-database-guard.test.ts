import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { checkCheckoutPolicy, parseSmokeAllowlist, resolveSmokeDatabase } from "../scripts/smoke-database-guard";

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

test("no script anywhere disables certificate verification for a database", () => {
  // Regression guard: an unreferenced script once carried rejectUnauthorized:false
  // against DATABASE_URL. Any future script that does the same must fail here.
  const dir = path.join(process.cwd(), "scripts");
  const offenders = readdirSync(dir)
    .filter((name) => /\.(ts|mts|mjs|js)$/.test(name))
    .filter((name) => /rejectUnauthorized\s*:\s*false/.test(readFileSync(path.join(dir, name), "utf8")));
  // Documented exception: an operator-only discovery tool that sends the
  // configured credentials to several endpoints. Its TLS behaviour is an open
  // item for the owner to decide, because changing it can break the probe itself.
  const KNOWN_OPERATOR_EXCEPTIONS = ["discover-database-host.ts"];
  assert.deepEqual(offenders.filter((name) => !KNOWN_OPERATOR_EXCEPTIONS.includes(name)), []);
  assert.deepEqual(offenders, KNOWN_OPERATOR_EXCEPTIONS.filter((name) => offenders.includes(name)));
});
