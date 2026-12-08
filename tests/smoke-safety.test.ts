import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveCiSmokeDatabaseTarget,
  resolveWriteSmokeDatabaseTarget,
} from "../scripts/smoke-safety";

const localTestUrl = "postgres://evora:evora@localhost:5432/evora_test";
const safeEnvironment = {
  CI: "true",
  WRITE_SMOKE_TEST: "1",
  DATABASE_URL: localTestUrl,
  TEST_DATABASE_URL: localTestUrl,
  DRIZZLE_KIT_DATABASE_URL: localTestUrl,
};

test("write smoke accepts only the explicit local CI test database", () => {
  const target = resolveWriteSmokeDatabaseTarget(safeEnvironment);
  assert.equal(target.remote, false);
  assert.equal(target.databaseName, "evora_test");
  assert.equal(target.connectionString, localTestUrl);
});

test("read smoke CI guard accepts the local disposable test target without write opt-in", () => {
  const target = resolveCiSmokeDatabaseTarget({
    CI: "true",
    DATABASE_URL: localTestUrl,
    TEST_DATABASE_URL: localTestUrl,
  });
  assert.equal(target.remote, false);
});

test("write smoke refuses missing opt-in, non-CI, Vercel, and production contexts", () => {
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, WRITE_SMOKE_TEST: undefined }),
    /WRITE_SMOKE_TEST/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, CI: undefined }),
    /non-Vercel CI/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, VERCEL: "1" }),
    /non-Vercel CI/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, VERCEL_ENV: "preview" }),
    /non-Vercel CI/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, NODE_ENV: "production" }),
    /production process/,
  );
});

test("write smoke refuses URL mismatches, aliases, driver overrides, and non-local targets", () => {
  assert.throws(
    () =>
      resolveWriteSmokeDatabaseTarget({
        ...safeEnvironment,
        DATABASE_URL: "postgres://evora:evora@localhost:5432/another_test",
      }),
    /exactly match/,
  );
  assert.throws(
    () =>
      resolveWriteSmokeDatabaseTarget({
        ...safeEnvironment,
        DRIZZLE_KIT_DATABASE_URL: "postgres://evora:evora@localhost:5432/other_test",
      }),
    /URL alias/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, PGHOST: "localhost" }),
    /overrides/,
  );
  assert.throws(
    () => resolveWriteSmokeDatabaseTarget({ ...safeEnvironment, PGSERVICE: "remote-service" }),
    /overrides/,
  );
  assert.throws(
    () =>
      resolveWriteSmokeDatabaseTarget({
        ...safeEnvironment,
        DATABASE_URL: "postgres://evora:evora@db.example.invalid:5432/evora_test",
        TEST_DATABASE_URL: "postgres://evora:evora@db.example.invalid:5432/evora_test",
        DRIZZLE_KIT_DATABASE_URL: undefined,
      }),
    /loopback/,
  );
  assert.throws(
    () =>
      resolveWriteSmokeDatabaseTarget({
        ...safeEnvironment,
        DATABASE_URL: "postgres://evora:evora@localhost:5432/evora_dev",
        TEST_DATABASE_URL: "postgres://evora:evora@localhost:5432/evora_dev",
        DRIZZLE_KIT_DATABASE_URL: undefined,
      }),
    /must end with/,
  );
});
