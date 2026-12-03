import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = process.cwd();
const stub = path.join(root, "tests/support/stub-server-only.cjs");
const probe = path.join(root, "tests/support/google-oauth-probe.ts");

async function runProbe(
  mode: string,
  env: Record<string, string> = {},
): Promise<Record<string, unknown>> {
  const { stdout } = await run(process.execPath, ["--import", "tsx", probe, mode], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      NODE_OPTIONS: `--require ${stub}`,
      ...env,
    } as NodeJS.ProcessEnv,
    timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const line = stdout.trim().split(/\r?\n/).at(-1);
  assert.ok(line, `probe ${mode} must print JSON`);
  return JSON.parse(line) as Record<string, unknown>;
}

function source(relative: string): string {
  return readFileSync(path.join(root, relative), "utf8");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/**
 * The sign-in button must send only the minimal identity scopes, prove the
 * callback with PKCE, and never carry the client secret anywhere a browser
 * could see it.
 */
test("Google authorization URL requests only openid/email/profile with PKCE and no secret", async () => {
  const secret = "unit-test-client-secret-value-not-real";
  const result = await runProbe("url", {
    GOOGLE_CLIENT_ID: "unit-test-client-id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: secret,
  });
  const href = String(result.href ?? "");
  const url = new URL(href);

  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.pathname, "/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(String(url.searchParams.get("code_challenge")).length, 43);
  assert.equal(String(url.searchParams.get("state")).length, 43);
  assert.equal(String(url.searchParams.get("nonce")).length, 43);
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://shop.example.com/api/auth/google/callback",
  );

  // The client secret must never appear in a URL the browser is sent to.
  assert.equal(url.searchParams.get("client_secret"), null);
  assert.ok(!href.includes(secret), "client secret leaked into the authorization URL");
  assert.ok(!href.includes("mail.google.com"), "no mail scope");
  assert.ok(!href.includes("drive"), "no drive scope");
  assert.ok(!href.includes("calendar"), "no calendar scope");
});

test("Google OAuth configuration is all-or-neither", async () => {
  const both = await runProbe("config", {
    GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "secret-value",
  });
  assert.equal(both.configured, true);

  const neither = await runProbe("config", {
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
  });
  assert.equal(neither.configured, false);

  const onlyId = await runProbe("config", {
    GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "",
  });
  assert.equal(onlyId.configured, false, "a lone client id must not enable the flow");
});

test("state values are stored hashed: deterministic, and never equal to the raw state", async () => {
  const { hash, hashAgain, otherStateHash } = await runProbe("state");
  assert.equal(typeof hash, "string");
  assert.match(String(hash), /^[a-f0-9]{64}$/, "sha-256 hex digest");
  assert.equal(hash, hashAgain, "hashing is deterministic");
  assert.notEqual(hash, otherStateHash, "distinct states hash distinctly");
  assert.notEqual(hash, "a".repeat(43), "raw state is never the stored value");
});

test("production callback origin comes from APP_ORIGIN only, https or loopback", async () => {
  const loopback = await runProbe("origin", {
    NODE_ENV: "production",
    APP_ORIGIN: "http://localhost:3000",
  });
  assert.equal(loopback.origin, "http://localhost:3000");

  const secure = await runProbe("origin", {
    NODE_ENV: "production",
    APP_ORIGIN: "https://shop.example.com",
  });
  assert.equal(secure.origin, "https://shop.example.com");

  const plainHttp = await runProbe("origin", {
    NODE_ENV: "production",
    APP_ORIGIN: "http://shop.example.com",
  });
  assert.equal(plainHttp.origin, null, "non-loopback http stays invalid in production");
});

test("Google OAuth stays server-only: module marker, no console, no client-side credentials", () => {
  const oauth = source("src/lib/security/google-oauth.ts");
  assert.match(oauth, /^import "server-only";/, "google-oauth must be server-only");
  assert.doesNotMatch(oauth, /console\./, "identity code must not log");

  // No client component may read the Google credentials or build the flow.
  const clientFiles = walk(path.join(root, "src")).filter((file) =>
    /\.(tsx|jsx|ts|js)$/.test(file) && readFileSync(file, "utf8").includes('"use client"'),
  );
  assert.ok(clientFiles.length > 0, "expected client components");
  for (const file of clientFiles) {
    const text = readFileSync(file, "utf8");
    assert.ok(
      !/GOOGLE_CLIENT_(ID|SECRET)/.test(text),
      `${path.relative(root, file)} must not reference Google client credentials`,
    );
    assert.ok(
      !/process\.env\.GOOGLE/.test(text),
      `${path.relative(root, file)} must not read GOOGLE_* env vars`,
    );
  }

  // The OAuth routes never print credentials or tokens.
  for (const route of [
    "src/app/api/auth/google/start/route.ts",
    "src/app/api/auth/google/callback/route.ts",
  ]) {
    const text = source(route);
    assert.doesNotMatch(text, /console\.(log|debug|info)\(/, route);
    assert.doesNotMatch(text, /clientSecret[^)]*console/, route);
  }
});

test("callback contract: constant-time state check, single-use DB state, sub-first identity, ban parity, session issue", () => {
  const callback = source("src/app/api/auth/google/callback/route.ts");
  const start = source("src/app/api/auth/google/start/route.ts");

  // OAuth CSRF: raw state in an httpOnly cookie is compared in constant time.
  assert.match(callback, /secureStringEqual\(returnedState, cookieState\)/);
  assert.equal(callback.match(/length !== 43/g)?.length, 2, "both sides must be 43 chars");

  // Single-use, DB-backed state consumed inside a locking transaction.
  assert.match(callback, /\.for\("update"\)/);
  assert.match(callback, /delete\(googleOAuthStates\)/);
  assert.match(start, /stateHash: oauthStateHash\(state\)/);
  assert.match(start, /store\.set\(GOOGLE_STATE_COOKIE, state,/);

  // Identity = provider + provider account id, resolved BEFORE any email
  // lookup, so a Google email change can never lock the account out or
  // create a second one.
  const fnAt = callback.indexOf("async function findOrCreateGoogleUser");
  assert.ok(fnAt > 0, "findOrCreateGoogleUser must exist");
  const subAt = callback.indexOf("eq(users.googleSub", fnAt);
  const emailAt = callback.indexOf("eq(users.email", fnAt);
  assert.ok(subAt > fnAt && emailAt > fnAt, "both lookups live in findOrCreateGoogleUser");
  assert.ok(subAt < emailAt, "the Google subject lookup must come first");

  // Server-side verification: verified email claim required, no frontend data.
  const oauth = source("src/lib/security/google-oauth.ts");
  assert.match(oauth, /payload\.email_verified !== true/);
  assert.match(oauth, /issuer: \["https:\/\/accounts\.google\.com", "accounts\.google\.com"\]/);
  assert.match(oauth, /algorithms: \["RS256"\]/);
  assert.match(oauth, /secureStringEqual\(payload\.nonce, input\.nonce\)/);

  // Same wall as password login: banned actors are refused on both legs.
  assert.match(start, /activeBanForRequest\(request\)/);
  assert.match(callback, /activeBanForRequest\(request\)/);

  // Redirect URI is built server-side from the configured callback path.
  assert.match(start, /new URL\(GOOGLE_CALLBACK_PATH, origin\)/);
  assert.match(callback, /new URL\(GOOGLE_CALLBACK_PATH, origin\)/);

  // A verified Google identity ends in the normal session pipeline (or the
  // existing 2FA challenge) — never in a client-writable cookie. The session
  // now also carries the request's user-agent fingerprint (#38).
  assert.match(callback, /await createAccountSession\(userId, sessionUserAgent\(request\)\)/);
  assert.match(callback, /startTwoFactorChallenge\(userId, "google"/);
  assert.match(callback, /planGoogleLink\(/);
  assert.equal(
    callback.match(/applyGoogleLink\(tx/g)?.length,
    2,
    "existing and raced rows both apply the S-01 linking plan",
  );
});
