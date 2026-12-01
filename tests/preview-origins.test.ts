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
    APP_ORIGIN: "https://web-stor-preview.vercel.app",
    VERCEL_URL: "web-stor-preview-7b4dsf5bb-ebrahim24.vercel.app",
    VERCEL_BRANCH_URL: "web-stor-preview-git-arena-35704321-web-stor-ebrahim24.vercel.app",
    VERCEL_PROJECT_PRODUCTION_URL: "web-stor-preview.vercel.app",
  };

  assert.equal(isAllowedOrigin("https://web-stor-preview.vercel.app", env), true);
  assert.equal(
    isAllowedOrigin("https://web-stor-preview-7b4dsf5bb-ebrahim24.vercel.app", env),
    true,
  );
  assert.equal(
    isAllowedOrigin(
      "https://web-stor-preview-git-arena-35704321-web-stor-ebrahim24.vercel.app",
      env,
    ),
    true,
  );
});

test("only exactly known hostnames pass — no suffix or look-alike matching", () => {
  const env = {
    APP_ORIGIN: "https://web-stor-preview.vercel.app",
    VERCEL_URL: "web-stor-preview-7b4dsf5bb-ebrahim24.vercel.app",
  };

  for (const origin of [
    "https://evil.vercel.app",
    "https://web-stor-preview.attacker.vercel.app",
    "https://web-stor-preview-7b4dsf5bb-ebrahim24.vercel.app.evil.com",
    "http://web-stor-preview.vercel.app",
    "https://web-stor-preview.vercel.app:8443",
    "https://web-stor-preview.vercel.app/path",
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
