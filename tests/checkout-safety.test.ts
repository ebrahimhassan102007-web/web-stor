import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = process.cwd();

type ProbeResponse = { status: number; body: string };

/**
 * Run `src/app/api/checkout/route.ts` in a production-like child process with a
 * network tripwire, so a response can only be produced without touching a
 * database. `query` and `body` let a test drive the request shape.
 */
async function probeCheckout(
  sessionSecret: string,
  options: { query?: string; body?: string } = {},
): Promise<ProbeResponse> {
  const probe = path.join(root, "tests/support/production-checkout-probe.ts");
  const tripwire = path.join(root, "tests/support/no-network.cjs");
  const serverOnlyStub = path.join(root, "tests/support/stub-server-only.cjs");

  const { stdout, stderr } = await run(
    process.execPath,
    ["--import", "tsx", probe],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        APP_ORIGIN: "https://store.test",
        DATABASE_URL: "postgresql://db.example.invalid:5432/evora_test",
        SESSION_SECRET: sessionSecret,
        ...(options.query ? { PROBE_QUERY: options.query } : {}),
        ...(options.body ? { PROBE_BODY: options.body } : {}),
        NODE_OPTIONS: `--require ${serverOnlyStub} --require ${tripwire}`,
      } as NodeJS.ProcessEnv,
      timeout: 60_000,
      maxBuffer: 1024 * 1024,
    },
  );

  assert.equal(stderr.includes("NETWORK_ATTEMPT"), false);
  const output = stdout.trim().split(/\r?\n/).at(-1);
  assert.ok(output, "probe must return a JSON response");
  return JSON.parse(output) as ProbeResponse;
}

test("production checkout returns 503 without opening a database connection", async () => {
  const response = await probeCheckout(randomBytes(32).toString("hex"));
  assert.equal(response.status, 503);
  assert.match(response.body, /CHECKOUT_DISABLED/);
});

test("a demo body cannot widen checkout past the disabled policy", async () => {
  // The body claims a wallet payment, but the wallet intent is read from the
  // query string only. A demo/labelled payload must still be refused, and it
  // must be refused *before* the request body is even parsed.
  const response = await probeCheckout(randomBytes(32).toString("hex"), {
    body: JSON.stringify({
      customerName: "Wallet Bypass Attempt",
      email: "bypass@example.invalid",
      paymentMethod: "wallet",
    }),
  });
  assert.equal(response.status, 503);
  assert.match(response.body, /CHECKOUT_DISABLED/);
});
