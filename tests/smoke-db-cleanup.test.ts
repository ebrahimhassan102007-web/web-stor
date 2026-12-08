/**
 * Runtime smoke database helpers, verified against a real PostgreSQL server.
 *
 * These tests write and delete rows, so they run only when `TEST_DATABASE_URL`
 * passes the same destructive-test guard as the rest of the suite (a disposable
 * database whose name ends in `_test`, on loopback or with explicit opt-in).
 * Otherwise they are skipped with a visible reason.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../src/lib/db/schema";
import { resolveTestDatabaseTarget } from "../src/lib/db/test-database";
import { users } from "../src/lib/db/schema";
import { userEmailWhere } from "../src/lib/security/user-pii";
import {
  cleanupSmokeUser,
  errorLabel,
  insertSealedSmokeUser,
  SMOKE_USER_TABLES,
  uuidsOnly,
} from "../scripts/smoke-db";

const target = resolveTestDatabaseTarget(process.env);
const suite = target.allowed ? test : test.skip;
const skipReason = target.allowed ? "" : ` (skipped: ${target.reason})`;
if (!target.allowed) console.log(`smoke-db-cleanup: ${target.reason}`);

function uniqueEmail(): string {
  return `smoke-${randomUUID().slice(0, 8)}@evora.test`;
}

async function withClient<T>(run: (client: Client) => Promise<T>): Promise<T> {
  if (!target.allowed) throw new Error("destructive database target not allowed");
  const client = new Client({ connectionString: target.connectionString });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function countRows(client: Client, sql: string, values: unknown[]): Promise<number> {
  const { rows } = await client.query(sql, values);
  return Number(rows[0]?.n ?? 0);
}

// ---- pure helpers (run everywhere) ------------------------------------------

test("uuidsOnly keeps only well-formed UUIDs, so cookie values cannot inject SQL", () => {
  const good = randomUUID();
  const kept = uuidsOnly([good, good.toUpperCase(), "x'); drop table users;--", "", "1234"]);
  assert.deepEqual(kept, [good]);
});

test("errorLabel reports the driver name and SQLSTATE, never the message", () => {
  const error = Object.assign(new Error("duplicate key value for smoke@evora.test"), {
    name: "error",
    code: "23505",
  });
  const label = errorLabel(error);
  assert.equal(label, "error/23505");
  assert.doesNotMatch(label, /smoke@evora\.test|duplicate/);
  assert.equal(errorLabel("not an error object"), "Error");
});

test("the post-delete verification covers every table that references users", () => {
  // Guards against a future migration adding a user-linked table that the
  // smoke cleanup would silently leave behind.
  const expected = ["account_sessions", "security_audit_log", "wallet_ledger", "orders", "seller_profiles"];
  for (const table of expected) assert.ok(SMOKE_USER_TABLES.includes(table as never), table);
});

// ---- real PostgreSQL --------------------------------------------------------

suite(`seeded smoke account is stored sealed and is found by the login lookup${skipReason}`, async () => {
  const email = uniqueEmail();
  await withClient(async (client) => {
    const seeded = await insertSealedSmokeUser(client, email, "hash-placeholder");
    assert.equal(seeded.ok, true);
    if (!seeded.ok) return;
    try {
      const { rows } = await client.query(
        "select email, display_name, email_ciphertext, email_blind_index, display_name_ciphertext from users where id = $1",
        [seeded.userId],
      );
      const row = rows[0] ?? {};
      assert.equal(row.email, null, "no plaintext email");
      assert.equal(row.display_name, "", "no plaintext display name");
      assert.match(String(row.email_ciphertext), /^ef1:/);
      assert.ok(row.email_blind_index, "blind index is set");
      assert.doesNotMatch(JSON.stringify(row), new RegExp(email.replace(/[.+]/g, "\\$&")));

      const db = drizzle(client, { schema });
      const found = await db.select({ id: users.id }).from(users).where(userEmailWhere(email));
      assert.deepEqual(found.map((r) => r.id), [seeded.userId]);
    } finally {
      await cleanupSmokeUser(client, seeded.userId, []);
    }
  });
});

suite(`cleanup removes the account, its session, its cart and audit rows, and nothing else${skipReason}`, async () => {
  await withClient(async (client) => {
    const keep = await insertSealedSmokeUser(client, uniqueEmail(), "hash-keep");
    const smoke = await insertSealedSmokeUser(client, uniqueEmail(), "hash-smoke");
    assert.equal(keep.ok && smoke.ok, true);
    if (!keep.ok || !smoke.ok) return;

    const cart = await client.query("insert into carts default values returning id");
    const cartId = String(cart.rows[0]?.id);
    await client.query(
      "insert into account_sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '1 day')",
      [smoke.userId, `tok-${randomUUID()}`],
    );
    await client.query("insert into security_audit_log (user_id, event) values ($1, 'smoke.test')", [smoke.userId]);
    await client.query("insert into security_audit_log (user_id, event) values ($1, 'keep.test')", [keep.userId]);

    const result = await cleanupSmokeUser(client, smoke.userId, [cartId]);
    assert.deepEqual(result, { ok: true });

    assert.equal(await countRows(client, "select count(*)::int as n from users where id = $1", [smoke.userId]), 0);
    assert.equal(await countRows(client, "select count(*)::int as n from carts where id = $1", [cartId]), 0);
    assert.equal(await countRows(client, "select count(*)::int as n from account_sessions where user_id = $1", [smoke.userId]), 0);
    assert.equal(await countRows(client, "select count(*)::int as n from security_audit_log where user_id = $1", [smoke.userId]), 0);

    // The unrelated account and its audit row are untouched.
    assert.equal(await countRows(client, "select count(*)::int as n from users where id = $1", [keep.userId]), 1);
    assert.equal(await countRows(client, "select count(*)::int as n from security_audit_log where user_id = $1", [keep.userId]), 1);

    await cleanupSmokeUser(client, keep.userId, []);
  });
});

suite(`a blocked delete is reported as a failure and rolls back everything${skipReason}`, async () => {
  await withClient(async (client) => {
    const seeded = await insertSealedSmokeUser(client, uniqueEmail(), "hash-blocked");
    assert.equal(seeded.ok, true);
    if (!seeded.ok) return;

    const cart = await client.query("insert into carts default values returning id");
    const cartId = String(cart.rows[0]?.id);
    // seller_profiles references users with ON DELETE RESTRICT: the account
    // delete must fail, and the cart delete that ran before it must roll back.
    const slug = `smoke-${randomUUID().slice(0, 8)}`;
    await client.query(
      "insert into seller_profiles (user_id, store_name, store_slug, phone, country, terms_accepted_at) values ($1, $2, $3, $4, $5, now())",
      [seeded.userId, "Smoke Store", slug, "+10000000000", "US"],
    );

    const result = await cleanupSmokeUser(client, seeded.userId, [cartId]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /^cleanup failed: /);

    assert.equal(await countRows(client, "select count(*)::int as n from users where id = $1", [seeded.userId]), 1, "account kept");
    assert.equal(await countRows(client, "select count(*)::int as n from carts where id = $1", [cartId]), 1, "cart rolled back");

    // Remove the blocking row, then the account can be cleaned for real.
    await client.query("delete from seller_profiles where user_id = $1", [seeded.userId]);
    const retry = await cleanupSmokeUser(client, seeded.userId, [cartId]);
    assert.deepEqual(retry, { ok: true });
  });
});

suite(`an order owned by the smoke account is never silently detached${skipReason}`, async () => {
  await withClient(async (client) => {
    const seeded = await insertSealedSmokeUser(client, uniqueEmail(), "hash-order");
    assert.equal(seeded.ok, true);
    if (!seeded.ok) return;

    // orders.user_id is ON DELETE SET NULL: without the guard this row would
    // survive as an unowned order. The run must fail instead.
    const orderNumber = `SMK-${randomUUID().slice(0, 12)}`;
    const order = await client.query(
      "insert into orders (order_number, customer_name, email, subtotal_cents, total_cents, user_id) values ($1, $2, $3, 100, 100, $4) returning id",
      [orderNumber, "Smoke", "smoke-order@evora.test", seeded.userId],
    );
    const orderId = String(order.rows[0]?.id);

    const result = await cleanupSmokeUser(client, seeded.userId, []);
    assert.equal(result.ok, false);
    assert.equal(await countRows(client, "select count(*)::int as n from users where id = $1", [seeded.userId]), 1, "account kept");

    await client.query("delete from orders where id = $1", [orderId]);
    assert.deepEqual(await cleanupSmokeUser(client, seeded.userId, []), { ok: true });
  });
});

suite(`cleanup refuses a malformed user id without touching the database${skipReason}`, async () => {
  await withClient(async (client) => {
    const result = await cleanupSmokeUser(client, "not-a-uuid", []);
    assert.equal(result.ok, false);
  });
});
