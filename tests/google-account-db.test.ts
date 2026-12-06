import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import { googleOAuthStates, users } from "../src/lib/db/schema";

function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } }).cause;
  const code = cause?.code ?? (error as { code?: string }).code;
  const message = error instanceof Error ? error.message : "";
  return code === "23505" || /duplicate key/i.test(message);
}

/**
 * The database is the final authority for "one account per Google identity":
 * regardless of which code path inserts, the unique indexes refuse a second
 * row for the same Google subject — and refuse a second row for the same
 * email as well.
 */
test("Google identity is unique in the database: one row per subject, one per email", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });

    const indexes = await client.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where tablename = 'users' and indexname = 'users_google_sub_idx'",
    );
    assert.equal(indexes.rows.length, 1, "the google sub index must exist");
    assert.match(indexes.rows[0]!.indexdef, /UNIQUE/, "google sub must be unique");

    await db.insert(users).values({
      email: "first@example.test",
      displayName: "First",
      emailVerifiedAt: new Date(),
      googleSub: "google-sub-unique-1",
    });

    // Same Google subject, different email → refused (no second account for
    // one Google identity, ever).
    await assert.rejects(
      db.insert(users).values({
        email: "second@example.test",
        displayName: "Second",
        emailVerifiedAt: new Date(),
        googleSub: "google-sub-unique-1",
      }),
      isUniqueViolation,
      "a second account for the same Google subject must be rejected",
    );

    // Same email, different Google subject → refused (an email cannot hold
    // two accounts either).
    await assert.rejects(
      db.insert(users).values({
        email: "first@example.test",
        displayName: "Other",
        emailVerifiedAt: new Date(),
        googleSub: "google-sub-unique-2",
      }),
      isUniqueViolation,
      "a second account for the same email must be rejected",
    );

    const rows = await db
      .select({ id: users.id, googleSub: users.googleSub })
      .from(users)
      .where(eq(users.googleSub, "google-sub-unique-1"));
    assert.equal(rows.length, 1, "exactly one row survives for the subject");
  } finally {
    await client.close();
  }
});

test("google OAuth state rows round-trip and are single-use by hash", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });

    const expiresAt = new Date(Date.now() + 600_000);
    await db.insert(googleOAuthStates).values({
      stateHash: "a".repeat(64),
      nonce: "n".repeat(43),
      codeVerifier: "v".repeat(43),
      returnTo: "/account",
      expiresAt,
    });

    // The primary key is the state hash: replaying the same state row is a
    // duplicate-key error, so a state can only ever be consumed once.
    await assert.rejects(
      db.insert(googleOAuthStates).values({
        stateHash: "a".repeat(64),
        nonce: "m".repeat(43),
        codeVerifier: "w".repeat(43),
        returnTo: "/account",
        expiresAt,
      }),
      isUniqueViolation,
      "state hashes must be single-use",
    );

    const [row] = await db
      .select()
      .from(googleOAuthStates)
      .where(eq(googleOAuthStates.stateHash, "a".repeat(64)))
      .limit(1);
    assert.ok(row);
    assert.equal(row.nonce, "n".repeat(43));

    await db
      .delete(googleOAuthStates)
      .where(eq(googleOAuthStates.stateHash, "a".repeat(64)));
    const after = await db
      .select()
      .from(googleOAuthStates)
      .where(eq(googleOAuthStates.stateHash, "a".repeat(64)));
    assert.equal(after.length, 0, "consumed state rows disappear");
  } finally {
    await client.close();
  }
});
