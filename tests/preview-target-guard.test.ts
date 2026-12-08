import assert from "node:assert/strict";
import test from "node:test";
import { checkPreviewTarget } from "../scripts/preview-target-guard";

const HOST = "ep-example-preview.c-10.eu-central-1.aws.neon.tech";
const DB = "evora_preview";
const GOOD = `postgresql://evora_preview:not-a-real-secret@${HOST}/${DB}?sslmode=require`;

test("the expected direct Preview target is accepted", () => {
  assert.deepEqual(checkPreviewTarget(GOOD, HOST, DB), { ok: true });
});

test("a pooled endpoint is refused even if it names the right host family", () => {
  const pooled = GOOD.replace(HOST, HOST.replace(".c-10", "-pooler.c-10"));
  const result = checkPreviewTarget(pooled, HOST.replace(".c-10", "-pooler.c-10"), DB);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.reasons.includes("pooled-endpoint"));
});

test("a different host or database is refused", () => {
  const otherHost = checkPreviewTarget(GOOD, "other.neon.tech", DB);
  const otherDb = checkPreviewTarget(GOOD, HOST, "evora_production");
  assert.equal(otherHost.ok, false);
  assert.equal(otherDb.ok, false);
  if (!otherHost.ok) assert.ok(otherHost.reasons.includes("host-mismatch"));
  if (!otherDb.ok) assert.ok(otherDb.reasons.includes("database-mismatch"));
});

test("production markers and missing inputs are refused", () => {
  const prodHost = checkPreviewTarget(
    `postgresql://u:p@ep-prod-main.neon.tech/${DB}`,
    "ep-prod-main.neon.tech",
    DB,
  );
  assert.equal(prodHost.ok, false);
  if (!prodHost.ok) assert.ok(prodHost.reasons.includes("production-marker"));
  const missing = checkPreviewTarget(undefined, HOST, DB);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.deepEqual(missing.reasons, ["secret-missing"]);
});

test("a failure never echoes the connection string", () => {
  const result = checkPreviewTarget("postgresql://evora_preview:leaked-pass@wrong.host/x", HOST, DB);
  assert.equal(result.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /leaked-pass|wrong\.host/);
});
