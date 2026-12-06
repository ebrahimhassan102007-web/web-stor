import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = process.cwd();
const stub = path.join(root, "tests/support/stub-server-only.cjs");
const probe = path.join(root, "tests/support/csrf-probe.ts");
const SECRET = "csrf-origin-probe-secret-with-at-least-32-chars";

type ProbeResult = {
  appOrigin: string;
  sameOrigin: boolean;
  wrongPort: boolean;
  crossOrigin: boolean;
  missingOrigin: boolean;
  missingHeader: boolean;
  mismatchedToken: boolean;
};

async function runProbe(appOrigin: string): Promise<ProbeResult> {
  const { stdout } = await run(process.execPath, ["--import", "tsx", probe], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      APP_ORIGIN: appOrigin,
      AUTH_SECRET: SECRET,
      NODE_OPTIONS: `--require ${stub}`,
    } as NodeJS.ProcessEnv,
    timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const line = stdout.trim().split(/\r?\n/).at(-1);
  assert.ok(line, "csrf probe must print JSON");
  return JSON.parse(line) as ProbeResult;
}

/**
 * Production origin policy. Loopback http is allowed (the same rule
 * google-oauth applies) so local/CI `next start` builds complete the signed
 * double-submit round trip; non-loopback origins stay https-only, and the
 * signed token check is unchanged.
 */
test("production origin policy: loopback http passes, everything else still fails", async () => {
  const loopback = await runProbe("http://localhost:3100");
  assert.equal(loopback.sameOrigin, true, "loopback http APP_ORIGIN must verify");
  assert.equal(loopback.wrongPort, false, "a different port is a different origin");
  assert.equal(loopback.crossOrigin, false, "cross-origin mutation stays rejected");
  assert.equal(loopback.missingOrigin, false, "absent Origin stays rejected");
  assert.equal(loopback.missingHeader, false, "missing CSRF header stays rejected");
  assert.equal(loopback.mismatchedToken, false, "token mismatch stays rejected");

  const nonLoopback = await runProbe("http://shop.example.com");
  assert.equal(
    nonLoopback.sameOrigin,
    false,
    "plain http is still invalid for non-loopback origins in production",
  );

  const https = await runProbe("https://shop.example.com");
  assert.equal(https.sameOrigin, true, "the production https path is unchanged");
  assert.equal(https.crossOrigin, false);
  assert.equal(https.mismatchedToken, false);
});
