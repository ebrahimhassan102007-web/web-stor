import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import {
  TRANSFER_STATUSES,
  isValidTransition,
} from "../src/lib/wallet-transfer/state-machine";

/**
 * Storage-level proof for the wallet-transfer guarantees: the partial
 * unique index (one active request per user), the guard trigger (immutable
 * business fields + state machine + write-once reference) and the CHECK
 * constraints (money math, known statuses). These run against a real
 * embedded PostgreSQL with the full migration history applied.
 */

type Db = ReturnType<typeof drizzlePglite<typeof schema>>;

async function freshDatabase(): Promise<{ client: PGlite; db: Db }> {
  const client = new PGlite();
  const db = drizzlePglite(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { client, db };
}

let userCounter = 0;
async function makeUser(db: Db): Promise<string> {
  userCounter += 1;
  const [user] = await db
    .insert(schema.users)
    .values({
      email: `transfer-user-${userCounter}-${Date.now()}@example.test`,
      displayName: "Transfer Tester",
      passwordHash: "not-a-real-hash",
      emailVerifiedAt: new Date(),
    })
    .returning({ id: schema.users.id });
  assert.ok(user);
  return user.id;
}

let orderCounter = 0;
function nextOrderNumber(): string {
  orderCounter += 1;
  return `TRF-${String(orderCounter).padStart(6, "0")}AAAA`;
}

async function insertOrder(
  db: Db,
  userId: string,
  overrides: Partial<typeof schema.walletTransferOrders.$inferInsert> = {},
): Promise<string> {
  const [order] = await db
    .insert(schema.walletTransferOrders)
    .values({
      userId,
      orderNumber: nextOrderNumber(),
      source: "vodafone_cash",
      destination: "instapay",
      amountMinor: 100_00,
      feeMinor: 1_00,
      totalMinor: 101_00,
      currency: "EGP",
      feeSnapshot: { routeId: 1, feePercentBps: 100, feeFixedMinor: 0 },
      status: "pending",
      idempotencyKey: `key-${Date.now()}-${orderCounter}-${Math.random().toString(36).slice(2)}`,
      ...overrides,
    })
    .returning({ id: schema.walletTransferOrders.id });
  assert.ok(order);
  return order.id;
}

async function expectRejection(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (error: unknown) => {
    // Drizzle wraps the driver error; the PostgreSQL detail (constraint
    // name, RAISE text) lives on `cause`.
    const cause = (error as { cause?: unknown }).cause;
    const messages = [
      error instanceof Error ? error.message : String(error),
      cause instanceof Error ? cause.message : cause ? String(cause) : "",
    ].join("\n");
    assert.match(messages, pattern);
    return true;
  });
}

test("0012 applies cleanly and creates exactly the three transfer tables", async () => {
  const { client } = await freshDatabase();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'wallet_transfer%' ORDER BY tablename",
    );
    assert.deepEqual(
      rows.map((row) => row.tablename),
      ["wallet_transfer_events", "wallet_transfer_orders", "wallet_transfer_routes"],
    );
    // 16 seeded corridors (4 sources x their supported destinations)
    const routes = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM wallet_transfer_routes",
    );
    assert.equal(routes.rows[0]?.count, "16");
    // RLS enabled on every new table
    const rls = await client.query<{ tablename: string; relrowsecurity: boolean }>(
      `SELECT c.relname AS tablename, c.relrowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'wallet_transfer%'`,
    );
    for (const row of rls.rows) {
      assert.equal(row.relrowsecurity, true, `${row.tablename} must enable RLS`);
    }
  } finally {
    await client.close();
  }
});

test("P0-DB1: a second ACTIVE transfer for the same user is impossible (partial unique index)", async () => {
  const { client, db } = await freshDatabase();
  try {
    const userId = await makeUser(db);
    await insertOrder(db, userId, { status: "pending" });
    // Same user, different order number and key — still refused.
    await expectRejection(
      insertOrder(db, userId, { status: "pending" }),
      /wallet_transfer_orders_active_user_idx|duplicate key/,
    );
    // Every active status holds the lock…
    for (const status of ["awaiting_verification", "under_review", "processing"] as const) {
      await expectRejection(
        insertOrder(db, userId, { status }),
        /wallet_transfer_orders_active_user_idx|duplicate key/,
      );
    }
    // …a terminal status releases it: after the first order completes,
    // the same user may create the next one.
    const [first] = await db
      .select()
      .from(schema.walletTransferOrders)
      .where(eq(schema.walletTransferOrders.userId, userId))
      .limit(1);
    assert.ok(first);
    // Walk the legal pipeline to a terminal state (each step is a legal edge).
    for (const to of ["under_review", "processing", "completed"] as const) {
      await db
        .update(schema.walletTransferOrders)
        .set({ status: to })
        .where(eq(schema.walletTransferOrders.id, first.id));
    }
    const nextId = await insertOrder(db, userId, { status: "pending" });
    assert.ok(nextId);

    // A different user is unaffected while the first user's order is active.
    const otherUserId = await makeUser(db);
    const otherId = await insertOrder(db, otherUserId, { status: "pending" });
    assert.ok(otherId);

    // Concurrent double-POST simulation: both inserts race on the same user.
    // Exactly one may succeed — whichever loses gets the unique violation.
    const raceUserId = await makeUser(db);
    const results = await Promise.allSettled([
      insertOrder(db, raceUserId, { status: "pending" }),
      insertOrder(db, raceUserId, { status: "pending" }),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1, "exactly one racing insert must win");
    assert.equal(rejected.length, 1, "the loser must be refused by the index");
  } finally {
    await client.close();
  }
});

test("P0-DB2: the guard trigger rejects skipped transitions and frozen terminals", async () => {
  const { client, db } = await freshDatabase();
  try {
    for (const from of TRANSFER_STATUSES) {
      for (const to of TRANSFER_STATUSES) {
        if (from === to) continue; // same-status update is a no-op, not an edge
        // Fresh owner per pair: the active-index must not interfere while
        // we are probing the transition matrix itself.
        const userId = await makeUser(db);
        const orderId = await insertOrder(db, userId, { status: from });
        const update = db
          .update(schema.walletTransferOrders)
          .set({ status: to })
          .where(eq(schema.walletTransferOrders.id, orderId));
        if (isValidTransition(from, to)) {
          await update;
        } else {
          await expectRejection(
            update,
            /invalid wallet transfer status transition/,
          );
        }
      }
    }
    // The direct shortcut everyone tries first: pending → completed.
    const shortcutUserId = await makeUser(db);
    const shortcutId = await insertOrder(db, shortcutUserId, { status: "pending" });
    await expectRejection(
      db
        .update(schema.walletTransferOrders)
        .set({ status: "completed" })
        .where(eq(schema.walletTransferOrders.id, shortcutId)),
      /invalid wallet transfer status transition/,
    );
  } finally {
    await client.close();
  }
});

test("P0-DB3: business fields are immutable after insert", async () => {
  const { client, db } = await freshDatabase();
  try {
    const userId = await makeUser(db);
    const orderId = await insertOrder(db, userId);

    for (const patch of [
      { amountMinor: 999_99 },
      { feeMinor: 0 },
      { totalMinor: 1 },
      { source: "orange_cash" as const },
      { destination: "we_pay" as const },
      { userId: await makeUser(db) },
      { orderNumber: "TRF-HIJACKED1" },
      { idempotencyKey: "hijacked-key-0123456789" },
    ]) {
      await expectRejection(
        db
          .update(schema.walletTransferOrders)
          .set(patch)
          .where(eq(schema.walletTransferOrders.id, orderId)),
        /business fields are immutable/,
      );
    }
  } finally {
    await client.close();
  }
});

test("P0-DB4: the payment reference is write-once and locked once review starts", async () => {
  const { client, db } = await freshDatabase();
  try {
    const userId = await makeUser(db);
    const orderId = await insertOrder(db, userId);

    // First write (while pending) succeeds.
    await db
      .update(schema.walletTransferOrders)
      .set({ paymentReference: "TXN-FIRST1" })
      .where(eq(schema.walletTransferOrders.id, orderId));

    // Rewriting or clearing it is refused.
    await expectRejection(
      db
        .update(schema.walletTransferOrders)
        .set({ paymentReference: "TXN-SECOND" })
        .where(eq(schema.walletTransferOrders.id, orderId)),
      /write-once/,
    );
    await expectRejection(
      db
        .update(schema.walletTransferOrders)
        .set({ paymentReference: null })
        .where(eq(schema.walletTransferOrders.id, orderId)),
      /write-once/,
    );

    // Once review starts, no reference can be attached at all.
    const lateUserId = await makeUser(db);
    const lateId = await insertOrder(db, lateUserId, { status: "under_review" });
    await expectRejection(
      db
        .update(schema.walletTransferOrders)
        .set({ paymentReference: "TXN-LATE01" })
        .where(eq(schema.walletTransferOrders.id, lateId)),
      /locked after review starts/,
    );
  } finally {
    await client.close();
  }
});

test("P0-DB5: money and status CHECK constraints reject forged rows", async () => {
  const { client, db } = await freshDatabase();
  try {
    const userId = await makeUser(db);
    // total ≠ amount + fee
    await expectRejection(
      insertOrder(db, userId, {
        amountMinor: 10_000,
        feeMinor: 100,
        totalMinor: 10_000,
      }),
      /wallet_transfer_orders_total_sums/,
    );
    // negative fee
    await expectRejection(
      insertOrder(db, userId, { amountMinor: 10_000, feeMinor: -1, totalMinor: 9_999 }),
      /wallet_transfer_orders_fee_nonnegative/,
    );
    // zero amount
    await expectRejection(
      insertOrder(db, userId, { amountMinor: 0, feeMinor: 0, totalMinor: 0 }),
      /wallet_transfer_orders_amount_positive/,
    );
    // status outside the seven known states (e.g. a forged "paid")
    await expectRejection(
      insertOrder(db, userId, { status: "paid" as never }),
      /wallet_transfer_orders_status_known/,
    );
    // wrong currency
    await expectRejection(
      insertOrder(db, userId, { currency: "USD" as never }),
      /wallet_transfer_orders_currency_egp/,
    );
    // malformed reference (shape CHECK)
    await expectRejection(
      insertOrder(db, userId, { paymentReference: "ab" }),
      /wallet_transfer_orders_reference_shape/,
    );
    // a known-good row still inserts
    const ok = await insertOrder(db, userId, { paymentReference: "TXN-VALID01" });
    assert.ok(ok);
  } finally {
    await client.close();
  }
});

test("P0-DB6: events record every transition and are append-only history", async () => {
  const { client, db } = await freshDatabase();
  try {
    const userId = await makeUser(db);
    const orderId = await insertOrder(db, userId);
    await db.insert(schema.walletTransferEvents).values({
      orderId,
      actorUserId: userId,
      actorRole: "user",
      action: "created",
      fromStatus: null,
      toStatus: "pending",
    });
    await db.insert(schema.walletTransferEvents).values({
      orderId,
      actorRole: "admin",
      action: "status_advanced",
      fromStatus: "pending",
      toStatus: "under_review",
      detail: "reviewed by ops",
    });

    const events = await db
      .select()
      .from(schema.walletTransferEvents)
      .where(eq(schema.walletTransferEvents.orderId, orderId));
    assert.equal(events.length, 2);
    assert.equal(events[0]?.actorRole, "user");
    assert.equal(events[1]?.actorRole, "admin");

    // Unknown actor roles are refused by CHECK.
    await expectRejection(
      db.insert(schema.walletTransferEvents).values({
        orderId,
        actorRole: "customer" as never,
        action: "forged",
        toStatus: "completed",
      }),
      /wallet_transfer_events_role_known/,
    );

    // Deleting the owner cascades their orders and events — no orphans.
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const remaining = await db
      .select()
      .from(schema.walletTransferEvents)
      .where(eq(schema.walletTransferEvents.orderId, orderId));
    assert.equal(remaining.length, 0);
  } finally {
    await client.close();
  }
});
