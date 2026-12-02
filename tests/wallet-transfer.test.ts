import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeTransferFee,
  isAmountWithinRouteBounds,
} from "../src/lib/wallet-transfer/fees";
import {
  ACTIVE_TRANSFER_STATUSES,
  TRANSFER_STATUSES,
  TRANSFER_TRANSITIONS,
  canTransition,
  isValidTransition,
} from "../src/lib/wallet-transfer/state-machine";
import {
  isClientIdempotencyKey,
  scopedTransferIdempotencyDigest,
} from "../src/lib/wallet-transfer/idempotency";
import {
  WALLET_DESTINATIONS,
  WALLET_SOURCES,
  isWalletDestination,
  isWalletSource,
} from "../src/lib/wallet-transfer/wallets";

const source = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

/* ------------------------------------------------------------------ */
/* Fee math — server-owned, integer, half-up                           */
/* ------------------------------------------------------------------ */

test("transfer fees are computed server-side with integer half-up rounding", () => {
  // 1% of 250.00 EGP = 2.50 EGP
  assert.deepEqual(computeTransferFee(25_000, { feePercentBps: 100, feeFixedMinor: 0 }), {
    feeMinor: 250,
    totalMinor: 25_250,
  });
  // percent + fixed together
  assert.deepEqual(computeTransferFee(1_000, { feePercentBps: 150, feeFixedMinor: 250 }), {
    feeMinor: 265,
    totalMinor: 1_265,
  });
  // zero percent, fixed only
  assert.deepEqual(computeTransferFee(1_000, { feePercentBps: 0, feeFixedMinor: 700 }), {
    feeMinor: 700,
    totalMinor: 1_700,
  });
  // exact half rounds UP: 150 bps of 50 = 0.75 -> 1
  assert.equal(
    computeTransferFee(50, { feePercentBps: 150, feeFixedMinor: 0 }).feeMinor,
    1,
  );
  // ordinary truncation direction of half-up: 1% of 333 = 3.33 -> 3
  assert.equal(
    computeTransferFee(333, { feePercentBps: 100, feeFixedMinor: 0 }).feeMinor,
    3,
  );
  // rejection of hostile inputs
  assert.throws(() => computeTransferFee(0, { feePercentBps: 100, feeFixedMinor: 0 }));
  assert.throws(() => computeTransferFee(-500, { feePercentBps: 100, feeFixedMinor: 0 }));
  assert.throws(() => computeTransferFee(1_000, { feePercentBps: 20_000, feeFixedMinor: 0 }));
});

test("route bounds accept only in-range amounts", () => {
  const bounds = { minAmountMinor: 5_000, maxAmountMinor: 5_000_000 };
  assert.equal(isAmountWithinRouteBounds(5_000, bounds), true);
  assert.equal(isAmountWithinRouteBounds(4_999, bounds), false);
  assert.equal(isAmountWithinRouteBounds(5_000_001, bounds), false);
  assert.equal(isAmountWithinRouteBounds(Number.NaN, bounds), false);
});

/* ------------------------------------------------------------------ */
/* State machine — role gates, no skipped edges, frozen terminals      */
/* ------------------------------------------------------------------ */

test("transfer state machine mirrors the documented pipeline", () => {
  // structural edges
  assert.equal(isValidTransition("pending", "under_review"), true);
  assert.equal(isValidTransition("under_review", "processing"), true);
  assert.equal(isValidTransition("processing", "completed"), true);
  assert.equal(isValidTransition("pending", "rejected"), true);
  // no skipped transitions, ever
  assert.equal(isValidTransition("pending", "completed"), false);
  assert.equal(isValidTransition("awaiting_verification", "completed"), false);
  assert.equal(isValidTransition("under_review", "completed"), false);
  // terminals are frozen
  for (const terminal of ["completed", "rejected", "cancelled"] as const) {
    for (const to of TRANSFER_STATUSES) {
      assert.equal(
        isValidTransition(terminal, to),
        false,
        `${terminal} must be terminal (tried ${to})`,
      );
    }
  }
  // every non-terminal has at least one forward edge
  for (const status of TRANSFER_STATUSES) {
    if ((["completed", "rejected", "cancelled"] as string[]).includes(status)) continue;
    assert.ok(TRANSFER_TRANSITIONS[status].length > 0, `${status} must progress`);
  }
});

test("only admin/system may approve, process, complete or reject", () => {
  assert.equal(canTransition("pending", "under_review", "admin"), true);
  assert.equal(canTransition("under_review", "processing", "admin"), true);
  assert.equal(canTransition("processing", "completed", "admin"), true);
  assert.equal(canTransition("pending", "rejected", "admin"), true);

  // user edges: submit reference and cancel pre-review — nothing else
  assert.equal(canTransition("pending", "awaiting_verification", "user"), true);
  assert.equal(canTransition("pending", "cancelled", "user"), true);
  assert.equal(canTransition("awaiting_verification", "cancelled", "user"), true);
  assert.equal(canTransition("pending", "under_review", "user"), false);
  assert.equal(canTransition("pending", "processing", "user"), false);
  assert.equal(canTransition("pending", "completed", "user"), false);
  assert.equal(canTransition("pending", "rejected", "user"), false);
  assert.equal(canTransition("processing", "completed", "user"), false);
  assert.equal(canTransition("under_review", "cancelled", "user"), false);
});

test("the four active statuses are exactly the one-active-rule set", () => {
  assert.deepEqual([...ACTIVE_TRANSFER_STATUSES], [
    "pending",
    "awaiting_verification",
    "under_review",
    "processing",
  ]);
  assert.equal(ACTIVE_TRANSFER_STATUSES.includes("completed"), false);
  assert.equal(ACTIVE_TRANSFER_STATUSES.includes("cancelled"), false);
  assert.equal(ACTIVE_TRANSFER_STATUSES.includes("rejected"), false);
});

/* ------------------------------------------------------------------ */
/* Idempotency + wallet allow-lists                                    */
/* ------------------------------------------------------------------ */

test("idempotency keys are bounded, printable and user-scoped", () => {
  assert.equal(isClientIdempotencyKey("a1b2c3d4e5f6g7h8"), true);
  assert.equal(isClientIdempotencyKey("short"), false);
  assert.equal(isClientIdempotencyKey(" has spaces padded key"), false);
  assert.equal(isClientIdempotencyKey("x".repeat(65)), false);
  assert.equal(isClientIdempotencyKey(42), false);

  const secret = "ci-only-auth-secret-that-is-long-enough-for-test-runs";
  const key = "a1b2c3d4e5f6g7h8";
  const mine = scopedTransferIdempotencyDigest("user-a", key, secret);
  const theirs = scopedTransferIdempotencyDigest("user-b", key, secret);
  assert.equal(mine, scopedTransferIdempotencyDigest("user-a", key, secret));
  assert.notEqual(mine, theirs, "scopes must never collide across users");
  assert.notEqual(mine, key, "the raw client key must not be stored");
  assert.throws(() => scopedTransferIdempotencyDigest("user-a", "bad", secret));
  assert.throws(() => scopedTransferIdempotencyDigest("user-a", key, "short"));
});

test("wallet sources and destinations follow the supported-corridor rule", () => {
  // InstaPay is destination-only
  assert.equal(isWalletSource("instapay"), false);
  assert.equal(isWalletDestination("instapay"), true);
  for (const wallet of WALLET_SOURCES) {
    assert.equal(isWalletSource(wallet), true);
    assert.equal(isWalletDestination(wallet), true);
  }
  assert.equal(isWalletSource("paypal"), false);
  assert.equal(isWalletDestination(""), false);
  // destinations are sources + instapay
  assert.equal(WALLET_DESTINATIONS.length, WALLET_SOURCES.length + 1);
});

/* ------------------------------------------------------------------ */
/* Static security assertions for the transfer surface                 */
/* ------------------------------------------------------------------ */

test("P0-T1: creation requires the full mutating-request guard chain", () => {
  const create = source("src/app/api/wallet/transfers/route.ts");
  assert.match(create, /export const dynamic = "force-dynamic"/);
  assert.match(create, /guardMutatingRequest\(req\)/, "CSRF/origin guard is mandatory");
  assert.match(create, /getCurrentAccountUser\(\)/, "session auth is mandatory");
  assert.match(create, /enforceRateLimit\(/, "rate limiting is mandatory");
  assert.match(create, /Idempotency-Key/, "creation must require an idempotency key");
  assert.match(create, /walletTransferCreateSchema\.safeParse/, "Zod validation is mandatory");
  assert.match(create, /ACTIVE_TRANSFER_EXISTS/, "the one-active rule must surface as 409");
  // honeypot check on the body
  assert.match(create, /isHoneypotTripped/);

  for (const route of [
    "src/app/api/wallet/transfers/[id]/reference/route.ts",
    "src/app/api/wallet/transfers/[id]/cancel/route.ts",
  ]) {
    const text = source(route);
    assert.match(text, /guardMutatingRequest\(req\)/, `${route}: guard required`);
    assert.match(text, /getCurrentAccountUser\(\)/, `${route}: auth required`);
    assert.match(text, /enforceRateLimit\(/, `${route}: rate limit required`);
    assert.match(text, /TRANSFER_NOT_FOUND/, `${route}: foreign ids must 404`);
  }
});

test("P0-T2: no client-supplied status/fee/owner field ever reaches the database", () => {
  // The create schema reads exactly three fields — unknown keys are stripped.
  const validation = source("src/lib/validation.ts");
  const bodyStart = validation.indexOf("walletTransferCreateSchema = z.object({");
  assert.ok(bodyStart > -1, "create schema must exist");
  const bodyEnd = validation.indexOf("});", bodyStart);
  const objectBody = validation.slice(bodyStart, bodyEnd);
  const keys = [...objectBody.matchAll(/^  (\w+):/gm)].map((match) => match[1]);
  assert.deepEqual(
    keys.sort(),
    ["amountMinor", "destination", "source"],
    "the create schema may read exactly source, destination and amountMinor",
  );

  // The client form only ever sends corridor + amount.
  const form = source("src/components/wallet-transfer-form.tsx");
  const bodyBlock = form.slice(form.indexOf("body: JSON.stringify"), form.indexOf("body: JSON.stringify") + 220);
  assert.match(bodyBlock, /source/);
  assert.match(bodyBlock, /destination/);
  assert.match(bodyBlock, /amountMinor/);
  assert.ok(!/feeMinor|totalMinor|"status"/.test(bodyBlock), "client must not send money/status fields");

  // No API route accepts a status or verification flag from the body.
  for (const route of [
    "src/app/api/wallet/transfers/route.ts",
    "src/app/api/wallet/transfers/quote/route.ts",
    "src/app/api/wallet/transfers/[id]/route.ts",
    "src/app/api/wallet/transfers/[id]/reference/route.ts",
    "src/app/api/wallet/transfers/[id]/cancel/route.ts",
  ]) {
    const text = source(route);
    assert.ok(
      !/payment_verified|paymentVerified/.test(text),
      `${route} must not know about payment verification flags`,
    );
    assert.ok(
      !/safeParse\([^)]*status/.test(text),
      `${route} must not parse a client status`,
    );
  }
});

test("P0-T3: transfer reads are scoped to the session user (IDOR)", () => {
  const service = source("src/lib/wallet-transfer/service.ts");
  assert.match(
    service,
    /eq\(walletTransferOrders\.userId,/,
    "every order read must filter by the owner",
  );
  // compare-and-set updates: never a blind UPDATE by id alone
  const casMatches = service.match(/eq\(walletTransferOrders\.status, from\)/g) ?? [];
  assert.ok(casMatches.length >= 3, "status changes must be compare-and-set");
  // one-active enforcement lives in the transaction (race-proof)
  assert.match(service, /inArray\(walletTransferOrders\.status, ACTIVE_TRANSFER_STATUSES\)/);
  assert.match(service, /23505/, "unique-violation must be handled, not crashed on");
});

test("P0-T4: the database migration carries the one-active index, guard trigger and RLS", () => {
  const sql = source("drizzle/0012_wallet_transfers.sql");
  assert.match(
    sql,
    /CREATE UNIQUE INDEX "wallet_transfer_orders_active_user_idx" ON "wallet_transfer_orders" \("user_id"\) WHERE "status" IN \('pending','awaiting_verification','under_review','processing'\)/,
    "the partial unique index is the race-proof one-active rule",
  );
  assert.match(sql, /CREATE FUNCTION wallet_transfer_orders_guard\(\)/);
  assert.match(sql, /BEFORE UPDATE ON wallet_transfer_orders/);
  // immutability of the money corridor
  for (const column of ["amount_minor", "fee_minor", "total_minor", "source", "destination", "user_id", "order_number"]) {
    assert.ok(
      sql.includes(`NEW.${column} IS DISTINCT FROM OLD.${column}`),
      `${column} must be immutable after insert`,
    );
  }
  // transition edges in the trigger must reject skipped transitions
  assert.ok(
    sql.includes(
      `(OLD.status = 'pending' AND NEW.status IN ('awaiting_verification','under_review','processing','rejected','cancelled'))`,
    ),
  );
  assert.ok(!sql.includes(`OLD.status = 'pending' AND NEW.status = 'completed'`));
  // reference can only be written once, and only pre-review
  assert.match(sql, /NEW\.payment_reference IS DISTINCT FROM OLD\.payment_reference/);
  // RLS on all three new tables
  for (const table of ["wallet_transfer_routes", "wallet_transfer_orders", "wallet_transfer_events"]) {
    assert.ok(
      sql.includes(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`),
      `${table} must enable RLS`,
    );
  }
});

test("P0-T5: reaching completed/rejected is impossible from any HTTP handler", () => {
  const apiDir = "src/app/api/wallet/transfers";
  for (const route of [
    `${apiDir}/route.ts`,
    `${apiDir}/quote/route.ts`,
    `${apiDir}/[id]/route.ts`,
    `${apiDir}/[id]/reference/route.ts`,
    `${apiDir}/[id]/cancel/route.ts`,
  ]) {
    const text = source(route);
    assert.ok(
      !/["']completed["']/.test(text) && !/["']rejected["']/.test(text),
      `${route} must never write a terminal state`,
    );
  }
  // the sanctioned path is the local ops CLI going through the state machine
  const ops = source("scripts/owner-ops.ts");
  assert.match(ops, /canTransition\(from, target, "admin"\)/);
  assert.match(ops, /case "transfers":/);
});
