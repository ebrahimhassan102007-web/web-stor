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
type Candidate = Endpoint & { user: string };

/**
 * Supavisor routes on the full user name (`postgres.<project-ref>`) and on the
 * cluster that hosts the tenant; the direct host routes on nothing. A tenant
 * that is not in the cluster the hostname names answers "Tenant or user not
 * found" (XX000) — indistinguishable, from outside, from a wrong password or a
 * broken application, which is why every combination is tried and labelled.
 */
function candidates(connectionUrl: URL): Candidate[] {
  const declaredUser = decodeURIComponent(connectionUrl.username);
  const ref = declaredUser.includes(".") ? declaredUser.split(".").pop() : undefined;
  const host = connectionUrl.hostname;
  const region =
    process.env.DATABASE_REGION?.trim() ||
    (/([a-z]{2}-[a-z]+-\d)/.exec(host)?.[1] ?? "us-east-1");

  const hosts: Endpoint[] = [];
  if (ref) {
    hosts.push({ label: "direct", host: `db.${ref}.supabase.co`, port: 5432 });
  }
  for (const cluster of ["aws-0", "aws-1"]) {
    for (const port of [6543, 5432]) {
      hosts.push({
        label: `pooler-${cluster}-${port}`,
        host: `${cluster}-${region}.pooler.supabase.com`,
        port,
      });
    }
  }
  hosts.push({ label: "pooler-region-6543", host: `${region}.pooler.supabase.com`, port: 6543 });

  const users = ref ? [declaredUser, "postgres"] : [declaredUser];
  const seen = new Set<string>();
  const list: Candidate[] = [];
  for (const endpoint of hosts) {
    for (const user of users) {
      const key = `${endpoint.host}:${endpoint.port}:${user}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ ...endpoint, user });
    }
  }
  return list;
}

async function probe(candidate: Candidate, connectionUrl: URL) {
  const startedAt = Date.now();
  const pool = new Pool({
    host: candidate.host,
    port: candidate.port,
    user: candidate.user,
    password: decodeURIComponent(connectionUrl.password),
    database: decodeURIComponent(connectionUrl.pathname.replace(/^\//, "")) || "postgres",
    max: 1,
    connectionTimeoutMillis: 8000,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const { rows } = await pool.query<{ products: number }>(
      "select count(*)::int as products from products",
    );
    return {
      label: candidate.label,
      user: candidate.user.includes(".") ? "project-scoped" : "plain",
      ok: true,
      products: rows[0]?.products ?? 0,
      ms: Date.now() - startedAt,
    };
  } catch (error) {
    const candidateError = error as { code?: unknown; message?: unknown; name?: unknown };
    const code =
      typeof candidateError.code === "string"
        ? candidateError.code
        : typeof candidateError.name === "string"
          ? candidateError.name
          : "unknown";
    const message = typeof candidateError.message === "string" ? candidateError.message : "";
    const reason = /tenant|not found/i.test(message)
      ? "tenant-or-user-not-found"
      : /password|authentication/i.test(message)
        ? "authentication"
        : /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i.test(code) ||
            /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i.test(message)
          ? `network:${code}`
          : code;
    return {
      label: candidate.label,
      user: candidate.user.includes(".") ? "project-scoped" : "plain",
      ok: false,
      reason,
      ms: Date.now() - startedAt,
    };
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function main() {
  const connectionString = resolveDatabaseUrl();
  const connectionUrl = new URL(connectionString);

  const results = [];
  for (const candidate of candidates(connectionUrl)) {
    results.push(await probe(candidate, connectionUrl));
  }

  const winner = results.find((result) => result.ok);
  console.log(
    `database-discovery ${JSON.stringify({
      ok: Boolean(winner),
      working: winner ? { host: winner.label, user: winner.user } : null,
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
