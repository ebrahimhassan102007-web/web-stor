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
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { resolveDatabaseUrl } from "../src/lib/db/config";

type Endpoint = { label: string; host: string; port: number };
type Candidate = Endpoint & { user: string; sni?: string };

/**
 * TLS for every probe. Certificate verification is always on. If a private CA
 * is needed, point DATABASE_CA_FILE at its PEM file; the probe never accepts an
 * unverified certificate. The servername is set when the endpoint needs one.
 */
function tlsOptions(servername?: string) {
  const caFile = process.env.DATABASE_CA_FILE?.trim();
  return {
    rejectUnauthorized: true as const,
    ...(caFile ? { ca: readFileSync(caFile, "utf8") } : {}),
    ...(servername ? { servername } : {}),
  };
}

/**
 * Supavisor routes on the full user name (`postgres.<project-ref>`) and on the
 * cluster that hosts the tenant; the direct host routes on nothing. A tenant
 * that is not in the cluster the hostname names answers "Tenant or user not
 * found" (XX000) — indistinguishable, from outside, from a wrong password or a
 * broken application, which is why every combination is tried and labelled.
 */
/**
 * Supavisor answers on `aws-<cluster>-<region>.pooler.supabase.com` and routes
 * by the project ref embedded in the user name. The cluster generation and the
 * region in that hostname are not reported anywhere the deployment can read, and
 * a wrong guess is answered with "Tenant or user not found" (XX000) — the same
 * thing a wrong password or a broken application looks like from outside. So the
 * sweep asks every cluster generation in every region Supabase runs, and only
 * the endpoints that actually answer are listed.
 */
const POOLER_REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "sa-east-1",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-central-2",
  "eu-north-1",
  "ap-south-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ap-northeast-2",
];

function candidates(connectionUrl: URL): Candidate[] {
  const declaredUser = decodeURIComponent(connectionUrl.username);
  const ref = declaredUser.includes(".") ? declaredUser.split(".").pop() : undefined;
  const preferredRegion = process.env.DATABASE_REGION?.trim();
  const regions = preferredRegion ? [preferredRegion] : POOLER_REGIONS;
  const directHost = ref ? `db.${ref}.supabase.co` : undefined;

  const list: Candidate[] = [];
  if (ref && directHost) {
    list.push({ label: "direct", host: directHost, port: 5432, user: declaredUser });
  }

  for (const cluster of ["aws-0", "aws-1"]) {
    for (const region of regions) {
      list.push({
        label: `pooler-${cluster}-${region}`,
        host: `${cluster}-${region}.pooler.supabase.com`,
        port: 6543,
        user: declaredUser,
      });
    }
  }

  if (ref) {
    // Supavisor can also resolve the tenant from TLS SNI rather than the user
    // name; a pooler endpoint reached without the right SNI answers "tenant not
    // found" exactly like a nonexistent tenant does.
    list.push({
      label: "pooler-aws-1-us-east-1-sni-project",
      host: "aws-1-us-east-1.pooler.supabase.com",
      port: 6543,
      user: declaredUser,
      sni: directHost,
    });
    list.push({
      label: "pooler-aws-0-us-east-1-sni-project",
      host: "aws-0-us-east-1.pooler.supabase.com",
      port: 6543,
      user: declaredUser,
      sni: directHost,
    });
    // The region-less shapes some clients are given.
    list.push({ label: "pooler-root-6543", host: "pooler.supabase.com", port: 6543, user: declaredUser });
    list.push({ label: "pooler-ref-sub", host: `${ref}.pooler.supabase.com`, port: 6543, user: declaredUser });
    list.push({ label: "pooler-dot-ref", host: `pooler.${ref}.supabase.com`, port: 6543, user: declaredUser });
    // Same tenant, spelled without the project suffix.
    list.push({
      label: "pooler-aws-0-us-east-1-plain",
      host: "aws-0-us-east-1.pooler.supabase.com",
      port: 6543,
      user: "postgres",
    });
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
    ssl: tlsOptions(candidate.sni),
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

/**
 * Whether a tenant is registered in a Supavisor cluster can be read without a
 * password: an unknown tenant is answered with "Tenant or user not found", a
 * known one with an authentication error. Probing a known-good project this way
 * separates "this project is not pooled anywhere" from "the hostname is wrong".
 */
async function tenantCheck(ref: string, host: string, port: number) {
  const pool = new Pool({
    host,
    port,
    user: `postgres.${ref}`,
    password: "not-a-password",
    database: "postgres",
    max: 1,
    connectionTimeoutMillis: 8000,
    ssl: tlsOptions(),
  });

  try {
    await pool.query("select 1");
    return { ref, host, tenant: "authenticated-with-dummy" };
  } catch (error) {
    const candidate = error as { message?: unknown };
    const message = typeof candidate.message === "string" ? candidate.message : "";
    const tenant = /tenant|not found/i.test(message)
      ? "absent"
      : /password|authentication|SASL|SCRAM/i.test(message)
        ? "present"
        : "unknown";
    return { ref, host, tenant };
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
  // Report the endpoints that matter: a region sweep of 34 hosts is noise once
  // every one of them answered the same way.
  const interesting = results.filter((result) =>
    /direct|us-east-1|sni|root|ref|plain|dot|co$/.test(result.label),
  );

  const altRef = process.env.ALT_PROJECT_REF?.trim();
  const altRegions = (process.env.ALT_PROJECT_REGION?.trim() || "eu-west-2").split(",");
  const altTenants = altRef
    ? await Promise.all(
        altRegions.flatMap((region) =>
          ["aws-0", "aws-1"].map((cluster) =>
            tenantCheck(altRef, `${cluster}-${region}.pooler.supabase.com`, 6543),
          ),
        ),
      )
    : [];

  console.log(
    `database-discovery ${JSON.stringify({
      ok: Boolean(winner),
      working: winner ? { host: winner.label, user: winner.user } : null,
      answered: interesting,
      silent: results.length - results.filter((result) => !String(result.reason ?? "").includes("ENOTFOUND")).length,
      altTenants: altTenants.length > 0 ? altTenants : undefined,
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
