import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { isReadOnlyPreview, shouldBlockPreviewRequest } from "../src/lib/security/preview-safety";

const readSource = (relativePath: string) =>
  readFileSync(path.join(process.cwd(), relativePath), "utf8");

const previewEnv = { VERCEL_ENV: "preview" };
const productionEnv = { VERCEL_ENV: "production" };

test("Preview is read-only: every non-safe HTTP method is blocked", () => {
  assert.equal(isReadOnlyPreview(previewEnv), true);
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "TRACE", "CONNECT"]) {
    assert.equal(
      shouldBlockPreviewRequest(method, "/api/cart/items", previewEnv),
      true,
      `${method} must not reach a Preview handler`,
    );
  }
  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    assert.equal(shouldBlockPreviewRequest(method, "/markets", previewEnv), false);
  }
  assert.equal(shouldBlockPreviewRequest("POST", "/api/cart/items", productionEnv), false);
  assert.equal(isReadOnlyPreview(productionEnv), false);
});

test("Preview blocks OAuth GET and HEAD handlers that persist or consume state", () => {
  for (const pathname of [
    "/api/auth/google/start",
    "/api/auth/google/callback",
    "/api/auth/google/start/",
    "/api/auth/google/callback/",
  ]) {
    for (const method of ["GET", "HEAD"]) {
      assert.equal(
        shouldBlockPreviewRequest(method, pathname, previewEnv),
        true,
        `${method} ${pathname} may mutate OAuth state`,
      );
    }
  }
  assert.equal(
    shouldBlockPreviewRequest("GET", "/api/catalog/omnibox", previewEnv),
    false,
    "read-only catalogue search remains available",
  );
});

test("Preview disables background cleanup and read-session maintenance writes", () => {
  const hygiene = readSource("src/lib/db/hygiene-schedule.ts");
  const sessions = readSource("src/lib/security/account-session.ts");
  const proxy = readSource("src/proxy.ts");
  const smoke = readSource("scripts/smoke-runtime.ts");
  const deploymentProbe = readSource("scripts/verify-deployment.ts");

  assert.match(hygiene, /isReadOnlyPreview\(\)/);
  assert.match(sessions, /!isReadOnlyPreview\(\)/);
  assert.match(proxy, /shouldBlockPreviewRequest\(request\.method, path\)/);
  assert.match(proxy, /!readOnlyPreview[\s\S]*?recordThreat/);
  assert.match(smoke, /VERCEL_ENV === "preview"[\s\S]*?runtime-smoke skipped/);
  assert.match(deploymentProbe, /VERCEL_ENV === "preview"[\s\S]*?database: "not contacted"/);
});
