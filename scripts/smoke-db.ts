/**
 * The database side of the runtime smoke test.
 *
 * Kept separate so the smoke script has one place that talks to Postgres, and so
 * the "no secrets in output" rule is easy to audit: nothing here returns a
 * connection string, a password or a row payload — only booleans and ids.
 */
export type SmokeDb = {
  /** Create (or refresh) a verified account with a known password hash. */
  seedVerifiedUser: (email: string, passwordHash: string) => Promise<boolean>;
  firstProductId: () => Promise<{ id: string | null; error?: string }>;
  /** Remove everything the smoke run created. Never throws. */
  cleanup: (email: string) => Promise<void>;
  close: () => Promise<void>;
};

type PgClient = {
  connect: () => Promise<void>;
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
};

export async function getDbClient(): Promise<SmokeDb | null> {
  if (!process.env.DATABASE_URL) return null;

  const pg = (await import("pg")) as unknown as {
    Client?: new (config: Record<string, unknown>) => PgClient;
    default?: { Client?: new (config: Record<string, unknown>) => PgClient };
  };
  const Client = pg.Client ?? pg.default?.Client;
  if (!Client) return null;

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });

  try {
    await client.connect();
  } catch {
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
          "select id::text as id from products where is_active order by created_at desc limit 1",
        );
        const id = rows[0]?.id;
        if (typeof id === "string" && id.length > 0) return { id };
        return { id: null, error: "no rows" };
      } catch (error) {
        // The name only — never the message, which can echo the statement.
        return { id: null, error: error instanceof Error ? error.name : "Error" };
      }
    },

    async cleanup(email) {
      const steps = [
        `delete from cart_items where cart_id in (select id from carts where user_id in (select id from users where email = $1))`,
        `delete from carts where user_id in (select id from users where email = $1)`,
        `delete from account_sessions where user_id in (select id from users where email = $1)`,
        `delete from users where email = $1`,
      ];
      for (const step of steps) {
        try {
          await client.query(step, [email]);
        } catch {
          /* best effort: a leftover demo row must not fail the build */
        }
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
}
