/**
 * The database side of the runtime smoke test.
 *
 * Kept separate so the smoke script has one place that talks to Postgres, and so
 * the "no secrets in output" rule is easy to audit: nothing here returns a
 * connection string, a password or a row payload — only booleans, product ids
 * and validated public department slugs (the same identifiers in storefront URLs).
 */
import { SEED_CATEGORIES } from "../src/lib/db/seed-data";
import { isDepartmentSlug } from "./smoke-departments";
import { resolveWriteSmokeDatabaseTarget } from "./smoke-safety";

const FALLBACK_DEPARTMENT_SLUGS = SEED_CATEGORIES.map((category) => category.slug);

export type SmokeDb = {
  /** Create (or refresh) a verified account with a known password hash. */
  seedVerifiedUser: (email: string, passwordHash: string) => Promise<boolean>;
  firstProductId: () => Promise<{ id: string | null; inputType?: string | null; error?: string }>;
  /** Server-owned fulfillment input type for a known product id (null if unreadable). */
  productInputTypeById: (id: string) => Promise<string | null>;
  /**
   * Public department slugs in the exact source order `getCategories()` uses
   * (`categories.id`), with the same `SEED_CATEGORIES` fallback when the table
   * is empty. Returns [] when unreadable so the caller fails closed.
   */
  listDepartmentSlugs: () => Promise<string[]>;
  /** Remove only the user/session and the anonymous cart created by this run. */
  cleanup: (email: string, cartId?: string) => Promise<void>;
  close: () => Promise<void>;
};

type PgClient = {
  connect: () => Promise<void>;
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
};

export async function getDbClient(): Promise<SmokeDb | null> {
  // Validate all gates before importing the driver or opening a socket. The
  // writer is CI-only and must use the exact local disposable test database.
  const target = resolveWriteSmokeDatabaseTarget();

  const pg = (await import("pg")) as unknown as {
    Client?: new (config: Record<string, unknown>) => PgClient;
    default?: { Client?: new (config: Record<string, unknown>) => PgClient };
  };
  const Client = pg.Client ?? pg.default?.Client;
  if (!Client) return null;

  const client = new Client({
    connectionString: target.connectionString,
    // The gate above rejects every non-loopback target. The CI Postgres service
    // is local and has no TLS endpoint; remote Smoke connections are impossible.
    ssl: false,
  });

  try {
    await client.connect();
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "unknown";
    const safeCode = /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";
    // Keep diagnostics useful in CI without printing a connection URL, host,
    // username, password, server message or any other driver-supplied detail.
    console.error(`write-smoke database connection failed (${safeCode})`);
    return null;
  }

  return {
    async seedVerifiedUser(email, passwordHash) {
      try {
        await client.query(
          `insert into users (email, display_name, password_hash, email_verified_at)
           values ($1, $2, $3, now())
           on conflict (email) do update
             set password_hash = excluded.password_hash,
                 email_verified_at = now()`,
          [email, "Smoke Test", passwordHash],
        );
        return true;
      } catch {
        return false;
      }
    },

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
        // The name only — never the message, which can echo the statement.
        return { id: null, error: error instanceof Error ? error.name : "Error" };
      }
    },

    async productInputTypeById(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      try {
        const { rows } = await client.query(
          "select input_type from products where id = $1 limit 1",
          [id],
        );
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

    async cleanup(email, cartId) {
      const steps: Array<{ query: string; values: unknown[] }> = [];
      if (cartId && /^[0-9a-f-]{36}$/i.test(cartId)) {
        steps.push(
          { query: "delete from cart_items where cart_id = $1::uuid", values: [cartId] },
          { query: "delete from carts where id = $1::uuid", values: [cartId] },
        );
      }
      steps.push(
        {
          query: "delete from account_sessions where user_id in (select id from users where email = $1)",
          values: [email],
        },
        { query: "delete from users where email = $1", values: [email] },
      );
      for (const step of steps) await client.query(step.query, step.values);
    },

    async close() {
      try {
        await client.end();
      } catch {
        /* already closed */
      }
    },
  };
}
