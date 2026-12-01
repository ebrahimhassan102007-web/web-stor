/**
 * Finds the host that actually serves this deployment's database.
 *
 * Supabase exposes the same project on several endpoints — the direct host, the
 * Supavisor pooler in two cluster generations, on two ports — and only one of
 * them is reachable from a given network. From outside that network there is no
 * way to tell which without trying, and a wrong guess looks exactly like a
 * broken application: every page returns 500 while the build reports success.
 *
 * This probe takes the credentials already configured in `DATABASE_URL`, tries
 * every endpoint in turn with a short timeout, and reports the outcome per
 * endpoint. It prints endpoint *labels* and coarse error codes only — never the
 * password, the user, or a full URL.
 *
 *   npm run discover:database
 *
 * It is an operator tool, not part of a deployment.
 */
import "dotenv/config";
import { Pool } from "pg";
import { resolveDatabaseUrl } from "../src/lib/db/config";

type Endpoint = { label: string; host: string; port: number };

/** `aws-0-us-east-1` and `aws-1-us-east-1` are different Supavisor clusters. */
function candidateEndpoints(host: string): Endpoint[] {
  const direct = host.replace(/^db\./, "").replace(/\.supabase\.co$/, "");
  const endpoints: Endpoint[] = [];

  if (direct !== host) {
    endpoints.push({ label: "direct", host, port: 5432 });
  }

  const region =
    process.env.DATABASE_REGION?.trim() ||
    (/([a-z]{2}-[a-z]+-\d)/.exec(host)?.[1] ?? "us-east-1");

  for (const cluster of ["aws-0", "aws-1"]) {
    endpoints.push({
      label: `pooler-${cluster}-6543`,
      host: `${cluster}-${region}.pooler.supabase.com`,
      port: 6543,
    });
  }
  for (const cluster of ["aws-0", "aws-1"]) {
    endpoints.push({
      label: `pooler-${cluster}-5432`,
      host: `${cluster}-${region}.pooler.supabase.com`,
      port: 5432,
    });
  }
  endpoints.push({ label: "pooler-region-6543", host: `${region}.pooler.supabase.com`, port: 6543 });

  return endpoints;
}

async function probe(endpoint: Endpoint, connectionString: string) {
  const startedAt = Date.now();
  const pool = new Pool({
    connectionString,
    max: 1,
    host: endpoint.host,
    port: endpoint.port,
    connectionTimeoutMillis: 8000,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const { rows } = await pool.query<{ products: number }>(
      "select count(*)::int as products from products",
    );
    return { label: endpoint.label, ok: true, products: rows[0]?.products ?? 0, ms: Date.now() - startedAt };
  } catch (error) {
    const candidate = error as { code?: unknown; message?: unknown; name?: unknown };
    const code =
      typeof candidate.code === "string"
        ? candidate.code
        : typeof candidate.name === "string"
          ? candidate.name
          : "unknown";
    const message = typeof candidate.message === "string" ? candidate.message : "";
    const reason = /tenant|not found/i.test(message)
      ? "tenant-or-user-not-found"
      : /password|authentication/i.test(message)
        ? "authentication"
        : code;
    return { label: endpoint.label, ok: false, reason, ms: Date.now() - startedAt };
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function main() {
  const connectionString = resolveDatabaseUrl();
  const url = new URL(connectionString);
  const results = [];

  for (const endpoint of candidateEndpoints(url.hostname)) {
    results.push(await probe(endpoint, connectionString));
  }

  const winner = results.find((result) => result.ok);
  console.log(
    `database-discovery ${JSON.stringify({
      ok: Boolean(winner),
      working: winner?.label ?? null,
      endpoints: results,
    })}`,
  );
  process.exit(winner ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error(
    `database-discovery ${JSON.stringify({ ok: false, error: (error as Error)?.name ?? "unknown" })}`,
  );
  process.exit(1);
});
