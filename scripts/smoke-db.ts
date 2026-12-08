/**
 * The database side of the runtime smoke test.
 *
 * Kept separate so the smoke script has one place that talks to Postgres, and so
 * the "no secrets in output" rule is easy to audit: nothing here returns a
 * connection string, a password or a row payload. Failures carry an error
 * *name* or a short fixed reason, never the driver message (which can echo SQL
 * or the connection target).
 *
 * Writes are limited to one synthetic account and the rows it creates:
 *  - the account is inserted through `sealUserIdentity`, the same sealed write
 *    path the application uses, so no plaintext personal data is stored;
 *  - carts are anonymous (linked by cookie, not by user), so the run deletes
 *    only the cart ids it observed in its own `evora_cart` cookies;
 *  - cleanup deletes inside one transaction and then verifies that nothing
 *    still references the account or those carts. A leftover is a failure.
 */
import { randomUUID } from "node:crypto";
import { SEED_CATEGORIES } from "../src/lib/db/seed-data";
import { sealUserIdentity } from "../src/lib/security/user-pii";
import { isDepartmentSlug } from "./smoke-departments";
import { resolveSmokeDatabase, type SmokeDatabaseEnv } from "./smoke-database-guard";

const FALLBACK_DEPARTMENT_SLUGS = SEED_CATEGORIES.map((category) => category.slug);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CleanupResult = { ok: true } | { ok: false; reason: string };

export type SeedResult = { ok: true; userId: string } | { ok: false; reason: string };

export type SmokeDb = {
  /** Create a verified account (sealed) with a known password hash. */
  seedVerifiedUser: (email: string, passwordHash: string) => Promise<SeedResult>;
  firstProductId: () => Promise<{ id: string | null; inputType?: string | null; error?: string }>;
  /** Server-owned fulfillment input type for a known product id (null if unreadable). */
  productInputTypeById: (id: string) => Promise<string | null>;
  /**
   * Public department slugs in the exact source order `getCategories()` uses
   * (`categories.id`), with the same `SEED_CATEGORIES` fallback when the table
   * is empty. Returns [] when unreadable so the caller fails closed.
   */
  listDepartmentSlugs: () => Promise<string[]>;
  /** Remove everything this run created and verify nothing remains. */
  cleanup: (userId: string | null, cartIds: readonly string[]) => Promise<CleanupResult>;
  /**
   * Row counts of the security tables a request can write without a user id
   * (threat events and bans are keyed by IP or fingerprint; audit rows may have
   * a null user). Read-only. Null when unreadable.
   */
  securityFootprint: () => Promise<SecurityFootprint | null>;
  close: () => Promise<void>;
};

export type SecurityFootprint = { threatEvents: number; bans: number; auditLog: number };

/**
 * The smoke run must not leave threat or ban rows behind. Those rows have no
 * user_id, so cleanup cannot remove them, and they are real security records
 * in any shared database, so the run must never delete them. A growing count
 * fails the run instead. An unreadable count also fails: it cannot be proven
 * clean.
 */
export function securityGrowthFailures(
  before: SecurityFootprint | null,
  after: SecurityFootprint | null,
): string[] {
  if (!before || !after) return ["security footprint unreadable: run cannot be shown clean"];
  const failures: string[] = [];
  const threatDelta = after.threatEvents - before.threatEvents;
  const banDelta = after.bans - before.bans;
  const auditDelta = after.auditLog - before.auditLog;
  if (threatDelta > 0) failures.push(`security_threat_events gained ${threatDelta} row(s) during the smoke run`);
  if (banDelta > 0) failures.push(`security_bans gained ${banDelta} row(s) during the smoke run`);
  if (auditDelta > 0) failures.push(`security_audit_log gained ${auditDelta} row(s) during the smoke run`);
  return failures;
}

export type PgClient = {
  connect: () => Promise<unknown>;
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
  end: () => Promise<void>;
};

/**
 * Tables that hold a `user_id` referencing the account. Used to verify, after
 * deletion, that no row still points at it. `orders` is listed as a guard: with
 * checkout disabled it must stay empty, and a row there aborts the cleanup.
 */
export const SMOKE_USER_TABLES = [
  "account_sessions",
  "pending_two_factor_challenges",
  "password_reset_tokens",
  "email_verification_codes",
  "user_totp",
  "totp_recovery_codes",
  "security_audit_log",
  "security_threat_events",
  "wallet_accounts",
  "wallet_ledger",
  "promo_redemptions",
  "orders",
  "order_disputes",
  "seller_profiles",
] as const;

/**
 * Children first. Each entry is [sql, usesCartIds]: cart statements take the
 * cart id array as $1; all others take the user id as $1. Each receives only
 * the one parameter it uses.
 * Passing an unused parameter makes PostgreSQL reject the statement (42P18).
 * Financial rows (wallet ledger, promo redemptions) are deliberately NOT deleted
 * here: a smoke account must never own any, so finding one makes the account
 * delete fail with ON DELETE RESTRICT, which the run reports as a failure.
 */
const DELETE_ORDER: ReadonlyArray<readonly [string, boolean]> = [
  ["delete from cart_items where cart_id = any($1::uuid[])", true],
  ["delete from carts where id = any($1::uuid[])", true],
  ["delete from account_sessions where user_id = $1", false],
  ["delete from pending_two_factor_challenges where user_id = $1", false],
  ["delete from password_reset_tokens where user_id = $1", false],
  ["delete from email_verification_codes where user_id = $1", false],
  ["delete from totp_recovery_codes where user_id = $1", false],
  ["delete from user_totp where user_id = $1", false],
  ["delete from security_audit_log where user_id = $1", false],
  ["delete from security_threat_events where user_id = $1", false],
] as const;

/** Error label only: never the message, which can echo SQL or the target. */
export function errorLabel(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const name = error instanceof Error ? error.name : "Error";
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? `${name}/${code}` : name;
}

/** Keeps only well-formed UUIDs, so a cookie value can never inject SQL. */
export function uuidsOnly(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => UUID_PATTERN.test(value)).map((value) => value.toLowerCase()))];
}

/**
 * Inserts one verified account, sealed exactly as registration writes it: no
 * plaintext email or display name. No upsert: a conflict fails the run instead
 * of rewriting an existing account.
 */
export async function insertSealedSmokeUser(
  client: PgClient,
  email: string,
  passwordHash: string,
): Promise<SeedResult> {
  try {
    const userId = randomUUID();
    const sealed = sealUserIdentity(userId, { email, displayName: "Smoke Test" });
    const { rows } = await client.query(
      `insert into users (id, email, display_name, email_ciphertext, email_blind_index, display_name_ciphertext, password_hash, email_verified_at)
       values ($1, $2, $3, $4, $5, $6, $7, now())
       returning id`,
      [
        userId,
        sealed.email,
        sealed.displayName,
        sealed.emailCiphertext,
        sealed.emailBlindIndex,
        sealed.displayNameCiphertext,
        passwordHash,
      ],
    );
    return rows[0]?.id === userId ? { ok: true, userId } : { ok: false, reason: "account insert returned no id" };
  } catch (error) {
    return { ok: false, reason: `account insert failed: ${errorLabel(error)}` };
  }
}

/**
 * Deletes one synthetic account, its sessions and the carts this run created,
 * in a single transaction, then verifies that no table still references them.
 * Any failure rolls back and is returned; the caller treats it as a failure.
 */
export async function cleanupSmokeUser(
  client: PgClient,
  userId: string,
  cartIds: readonly string[],
): Promise<CleanupResult> {
  if (!UUID_PATTERN.test(userId)) return { ok: false, reason: "cleanup skipped: no valid smoke user id" };
  const carts = uuidsOnly(cartIds);

  try {
    await client.query("begin");

    // These tables detach rather than block (ON DELETE SET NULL), so a row
    // would survive silently. Refuse to continue instead.
    for (const table of ["orders", "promo_redemptions"] as const) {
      const found = await client.query(`select count(*)::int as n from ${table} where user_id = $1`, [userId]);
      if (Number(found.rows[0]?.n ?? 0) > 0) {
        throw new Error(`unexpected ${table} rows for the smoke account (checkout must be disabled)`);
      }
    }

    for (const [statement, usesCarts] of DELETE_ORDER) {
      await client.query(statement, usesCarts ? [carts] : [userId]);
    }
    const deleted = await client.query("delete from users where id = $1", [userId]);
    if (deleted.rowCount !== 1) throw new Error("smoke account row was not removed");

    for (const table of SMOKE_USER_TABLES) {
      const left = await client.query(`select count(*)::int as n from ${table} where user_id = $1`, [userId]);
      if (Number(left.rows[0]?.n ?? 0) > 0) throw new Error(`rows remain in ${table}`);
    }
    if (carts.length > 0) {
      const leftCarts = await client.query("select count(*)::int as n from carts where id = any($1::uuid[])", [carts]);
      if (Number(leftCarts.rows[0]?.n ?? 0) > 0) throw new Error("smoke cart rows remain");
    }

    await client.query("commit");
    return { ok: true };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* the transaction may already be closed */
    }
    return { ok: false, reason: `cleanup failed: ${errorLabel(error)}` };
  }
}

export async function getDbClient(
  env: SmokeDatabaseEnv = process.env as SmokeDatabaseEnv,
): Promise<{ ok: true; db: SmokeDb } | { ok: false; reason: string }> {
  const target = resolveSmokeDatabase(env);
  if (!target.ok) return { ok: false, reason: target.reason };

  const pg = (await import("pg")) as unknown as {
    Client?: new (config: Record<string, unknown>) => PgClient;
    default?: { Client?: new (config: Record<string, unknown>) => PgClient };
  };
  const Client = pg.Client ?? pg.default?.Client;
  if (!Client) return { ok: false, reason: "database driver unavailable" };

  const client = new Client({
    connectionString: target.connectionString,
    ssl: target.ssl,
    application_name: "evora-smoke",
  });

  try {
    await client.connect();
  } catch (error) {
    return { ok: false, reason: `database connection failed: ${errorLabel(error)}` };
  }

  const db: SmokeDb = {
    seedVerifiedUser: (email, passwordHash) => insertSealedSmokeUser(client, email, passwordHash),

    async firstProductId() {
      try {
        const { rows } = await client.query(
          `select p.id::text as id, p.input_type as "inputType"
           from products p
           where p.is_active
             and (
               p.seller_id is null
               or exists (
                 select 1 from seller_profiles sp
                 where sp.id = p.seller_id and sp.status = 'approved'
               )
             )
           order by p.created_at desc
           limit 1`,
        );
        const id = rows[0]?.id;
        const inputType = rows[0]?.inputType;
        if (typeof id === "string" && id.length > 0) {
          return { id, inputType: typeof inputType === "string" ? inputType : null };
        }
        return { id: null, error: "no rows" };
      } catch (error) {
        return { id: null, error: error instanceof Error ? error.name : "Error" };
      }
    },

    async productInputTypeById(id) {
      if (!UUID_PATTERN.test(id)) return null;
      try {
        const { rows } = await client.query("select input_type from products where id = $1 limit 1", [id]);
        const inputType = rows[0]?.input_type;
        return typeof inputType === "string" ? inputType : null;
      } catch {
        return null;
      }
    },

    async listDepartmentSlugs() {
      try {
        const { rows } = await client.query("select slug from categories order by id");
        if (rows.length === 0) return [...FALLBACK_DEPARTMENT_SLUGS];
        return rows
          .map((row) => row.slug)
          .filter((slug): slug is string => typeof slug === "string" && isDepartmentSlug(slug));
      } catch {
        return [];
      }
    },

    async cleanup(userId, cartIds) {
      if (!userId) return { ok: true };
      return cleanupSmokeUser(client, userId, cartIds);
    },

    async securityFootprint() {
      try {
        const { rows } = await client.query(
          `select (select count(*)::int from security_threat_events) as "threatEvents",
                  (select count(*)::int from security_bans) as "bans",
                  (select count(*)::int from security_audit_log) as "auditLog"`,
        );
        const row = rows[0];
        if (!row) return null;
        return { threatEvents: Number(row.threatEvents), bans: Number(row.bans), auditLog: Number(row.auditLog) };
      } catch {
        return null;
      }
    },

    async close() {
      try {
        await client.end();
      } catch {
        /* already closed */
      }
    },
  };

  return { ok: true, db };
}
