/**
 * A preview deployment answers on more than one hostname, and a reviewer will
 * open whichever one they were given. If only `APP_ORIGIN` were trusted, every
 * mutation from the generated URL would be rejected as cross-site — sign-in,
 * cart and checkout would fail on a site that looks fine.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedOrigins,
  isAllowedOrigin,
  normalizeOrigin,
} from "../src/lib/security/allowed-origins";

test("the canonical origin and the deployment hostnames are all accepted", () => {
  const env = {
    APP_ORIGIN: "https://evora-preview.vercel.app",
    VERCEL_URL: "evora-preview-7b4dsf5bb-ebrahim24.vercel.app",
    VERCEL_BRANCH_URL: "evora-preview-git-preview-1f2e3d-ebrahim24.vercel.app",
    VERCEL_PROJECT_PRODUCTION_URL: "evora-preview.vercel.app",
  };

  assert.equal(isAllowedOrigin("https://evora-preview.vercel.app", env), true);
  assert.equal(
    isAllowedOrigin("https://evora-preview-7b4dsf5bb-ebrahim24.vercel.app", env),
    true,
  );
  assert.equal(
    isAllowedOrigin(
      "https://evora-preview-git-preview-1f2e3d-ebrahim24.vercel.app",
      env,
    ),
    true,
  );
});

test("only exactly known hostnames pass — no suffix or look-alike matching", () => {
  const env = {
    APP_ORIGIN: "https://evora-preview.vercel.app",
    VERCEL_URL: "evora-preview-7b4dsf5bb-ebrahim24.vercel.app",
  };

  for (const origin of [
    "https://evil.vercel.app",
    "https://evora-preview.attacker.vercel.app",
    "https://evora-preview-7b4dsf5bb-ebrahim24.vercel.app.evil.com",
    "http://evora-preview.vercel.app",
    "https://evora-preview.vercel.app:8443",
    "https://evora-preview.vercel.app/path",
  ]) {
    assert.equal(isAllowedOrigin(origin, env), false, origin);
  }
});

test("a deployment with no platform hostnames trusts only APP_ORIGIN", () => {
  const origins = allowedOrigins({ APP_ORIGIN: "https://shop.example.com" });
  assert.deepEqual([...origins], ["https://shop.example.com"]);
});

test("APP_ORIGIN must be a bare https origin", () => {
  for (const value of [
    "http://shop.example.com",
    "https://shop.example.com/",
    "https://shop.example.com/path",
    "https://user:pass@shop.example.com",
    "",
    undefined,
  ]) {
    if (value === "https://shop.example.com/") {
      assert.equal(normalizeOrigin(value), "https://shop.example.com");
      continue;
    }
    assert.equal(normalizeOrigin(value), null, String(value));
  }
});

test("loopback http origins are accepted for local and CI mutations", () => {
  // `next start` runs with NODE_ENV=production, where only the allowlist
  // counts — without this, login/transfer POSTs from the local E2E server
  // are rejected as cross-site even though the browser is on localhost.
  assert.equal(normalizeOrigin("http://localhost:3100"), "http://localhost:3100");
  assert.equal(normalizeOrigin("http://127.0.0.1:3100"), "http://127.0.0.1:3100");
  assert.equal(
    isAllowedOrigin("http://localhost:3100", { APP_ORIGIN: "http://localhost:3100" }),
    true,
  );
  // Non-loopback plain http is still refused.
  assert.equal(normalizeOrigin("http://shop.example.com"), null);
  assert.equal(
    isAllowedOrigin("http://evil.example.com", { APP_ORIGIN: "http://localhost:3100" }),
    false,
  );
});
