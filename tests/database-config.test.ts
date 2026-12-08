import assert from "node:assert/strict";
import test from "node:test";
import { resolveDatabaseUrl } from "../src/lib/db/config";

test("remote PostgreSQL URLs always require full TLS verification", () => {
  const normalized = resolveDatabaseUrl({
    DATABASE_URL:
      "postgresql://smoke:example@db.example.invalid:5432/evora?sslmode=disable&ssl=no-verify&application_name=evora",
  });
  const url = new URL(normalized);

  assert.equal(url.searchParams.get("sslmode"), "verify-full");
  assert.equal(url.searchParams.has("ssl"), false);
  assert.equal(url.searchParams.get("application_name"), "evora");
});

test("remote URLs without SSL options are normalized to verify-full", () => {
  const normalized = resolveDatabaseUrl({
    DATABASE_URL: "postgres://smoke:example@db.example.invalid:5432/evora",
  });
  assert.equal(new URL(normalized).searchParams.get("sslmode"), "verify-full");
});

test("loopback test PostgreSQL URLs remain compatible with local CI", () => {
  const local = "postgres://evora:evora@localhost:5432/evora_test";
  assert.equal(resolveDatabaseUrl({ DATABASE_URL: local }), local);
});

test("remote host overrides remain rejected before TLS normalization", () => {
  assert.throws(
    () =>
      resolveDatabaseUrl({
        DATABASE_URL:
          "postgres://smoke:example@localhost:5432/evora_test?host=db.example.invalid",
      }),
    /host override/,
  );
});
