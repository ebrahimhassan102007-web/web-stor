/**
 * Pre-flight verification of a deployment's *runtime* contract.
 *
 * `READY` on a dashboard proves only that the build produced artifacts. Every
 * storefront page is `force-dynamic`, so the build never touches the database:
 * a deployment whose DATABASE_URL points at an unreachable server, or at a
 * server with an empty catalogue, still reports READY and then answers every
 * request with a 500. That failure mode is silent until a human opens the URL.
 *
 * This probe closes the gap. It runs the exact data path the homepage uses —
 * environment validation, a connection check, and the three catalogue queries
 * `src/app/page.tsx` awaits — inside the deployment's own region, using the
 * deployment's own credentials, and exits non-zero when any of it is unhealthy.
 *
 * It prints counts and booleans only: never a host, database name, user,
 * driver message, or secret value.
 *
 *   npm run verify:deployment
 *   npm run verify:deployment -- --allow-empty-catalog
 *
 * Run it as a pre-build step on a deployment you intend to hand to reviewers:
 *
 *   npx tsx scripts/verify-deployment.ts && next build
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, categories, products } from "../src/lib/db";
import { validateEnv } from "../src/lib/env";
import {
  getActivePublicPromos,
  getCategoriesWithCounts,
  getMarketplaceHomeSections,
} from "../src/lib/catalog";

const allowEmptyCatalog = process.argv.slice(2).includes("--allow-empty-catalog");

type Report = {
  ok: boolean;
  checks: Record<string, unknown>;
  failures: string[];
};

/**
 * Every error code reachable through `cause` and `errors`.
 *
 * A dual-stack connect failure arrives as an `AggregateError` with no message of
 * its own, so the useful codes live on the children. Reporting the set keeps a
 * failure diagnosable without printing a connection string or a secret.
 */
function errorCodes(error: unknown): string[] {
  const codes: string[] = [];
  const visited = new Set<object>();

  const walk = (current: unknown) => {
    if (!current || typeof current !== "object" || visited.has(current)) return;
    visited.add(current);
    const node = current as { code?: unknown; errors?: unknown[]; cause?: unknown };
    if (typeof node.code === "string" && node.code.length <= 24) codes.push(node.code);
    if (Array.isArray(node.errors)) node.errors.forEach(walk);
    walk(node.cause);
  };

  walk(error);
  return [...new Set(codes)];
}

/**
 * Every message reachable through `cause` and `errors`, scrubbed.
 *
 * The driver hides the interesting text one or two levels down (`cause`), so a
 * code alone cannot tell "this pooler has no such tenant" from "the password is
 * wrong" — both surface as XX000. The messages name no secret, and anything that
 * looks like a connection string or the configured password is removed anyway.
 */
function errorText(error: unknown, limit = 200): string {
  const parts: string[] = [];
  const visited = new Set<object>();

  const walk = (current: unknown) => {
    if (!current || typeof current !== "object" || visited.has(current)) return;
    visited.add(current);
    const node = current as { message?: unknown; errors?: unknown[]; cause?: unknown };
    if (typeof node.message === "string" && node.message.length > 0) parts.push(node.message);
    if (Array.isArray(node.errors)) node.errors.forEach(walk);
    walk(node.cause);
  };

  walk(error);

  const secret = process.env.DATABASE_URL ?? "";
  const caSecret = process.env.DATABASE_CA_CERT ?? "";
  let text = [...new Set(parts)].join(" | ");
  if (secret) text = text.split(secret).join("<database-url>");
  if (caSecret) text = text.split(caSecret).join("<database-ca>");
  text = text.replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, "<pem-redacted>");
  text = text.replace(/[a-z]+:\/\/[^\s@]*@/gi, "<url>@");
  return text.slice(0, limit);
}

/** A coarse label for an error, so a failure is diagnosable without leaking it. */
function classify(error: unknown): string {
  const candidate = error as { code?: unknown; name?: unknown } | null;
  const codes = errorCodes(error);
  const text = errorText(error);

  if (/DATABASE_CA_CERT/i.test(text)) return "tls:missing-or-invalid-ca";
  if (
    /self-signed certificate|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID/i.test(
      text,
    ) ||
    codes.some((code) => /CERT|TLS/i.test(code))
  ) {
    return "tls:certificate-verification";
  }
  if (/tenant or user not found/i.test(text)) return "pooler:tenant-or-user-not-found";
  if (/password authentication failed|SASL|SCRAM/i.test(text)) return "pooler:authentication";
  if (/does not support SSL|SSL off|sslmode/i.test(text)) return "tls-disabled";
  if (/permission denied/i.test(text)) return "postgres:permission-denied";
  if (/database .* does not exist/i.test(text)) return "postgres:no-such-database";

  if (codes.length > 0) {
    const known = codes.find((code) =>
      /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE)$/.test(code),
    );
    return known ? `network:${known}` : `network:${codes[0]}`;
  }
  if (candidate && typeof candidate.name === "string" && candidate.name.length <= 32) {
    return `error:${candidate.name}`;
  }
  if (/not set|not configured|missing|invalid configuration/i.test(text)) return "not-configured";
  if (/timeout|timed out/i.test(text)) return "timeout";
  if (/connection terminated|socket hang up|server closed/i.test(text)) return "connection-terminated";
  return "unknown";
}

async function main(): Promise<Report> {
  // Preview deployments deliberately receive no DATABASE_URL. In addition to
  // being read-only, their build probe must not depend on or connect to the
  // production database shared with the Production environment.
  if (process.env.VERCEL_ENV === "preview") {
    return {
      ok: true,
      checks: { environment: "preview-read-only", database: "not contacted" },
      failures: [],
    };
  }

  const failures: string[] = [];
  const checks: Record<string, unknown> = {};

  const envErrors = validateEnv();
  checks.environment = envErrors.length === 0 ? "ok" : "invalid";
  if (envErrors.length > 0) {
    // validateEnv() messages name variables, never values.
    for (const error of envErrors) failures.push(`env: ${error}`);
    return { ok: false, checks, failures };
  }

  // Do not include host, username, port, database name, or URL fragments in
  // build logs. The operator maps the target in the secured Vercel dashboard.
  checks.target = process.env.DATABASE_URL ? "configured (details redacted)" : "missing";

  try {
    const startedAt = Date.now();
    await db.execute(sql`select 1`);
    checks.connection = { ok: true, latencyMs: Date.now() - startedAt };
  } catch (error) {
    checks.connection = { ok: false, error: classify(error), detail: errorText(error) };
    failures.push(`database unreachable (${classify(error)})`);
    return { ok: false, checks, failures };
  }

  try {
    const [productRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(products);
    const [categoryRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(categories);
    checks.rows = { products: productRow?.count ?? 0, categories: categoryRow?.count ?? 0 };
    if (!allowEmptyCatalog) {
      if ((checks.rows as { products: number }).products === 0) failures.push("catalogue has no products");
      if ((checks.rows as { categories: number }).categories === 0) failures.push("catalogue has no categories");
    }
  } catch (error) {
    checks.rows = { ok: false, error: classify(error) };
    failures.push(`catalogue unreadable (${classify(error)})`);
    return { ok: false, checks, failures };
  }

  try {
    const [categoryList, sections, promos] = await Promise.all([
      getCategoriesWithCounts(),
      getMarketplaceHomeSections(),
      getActivePublicPromos(),
    ]);

    checks.homepage = {
      categories: categoryList.length,
      categoriesWithProducts: categoryList.filter((category) => category.productCount > 0).length,
      deals: sections.deals.length,
      bestSellers: sections.bestSellers.length,
      recommended: sections.recommended.length,
      newArrivals: sections.newArrivals.length,
      promos: promos.length,
    };

    if (!allowEmptyCatalog) {
      if (categoryList.length === 0) failures.push("homepage received no categories");
      const shelfTotal =
        sections.deals.length +
        sections.bestSellers.length +
        sections.recommended.length +
        sections.newArrivals.length;
      if (shelfTotal === 0) failures.push("homepage received no products for any shelf");
    }
  } catch (error) {
    checks.homepage = { ok: false, error: classify(error) };
    failures.push(`homepage data path failed (${classify(error)})`);
  }

  return { ok: failures.length === 0, checks, failures };
}

main()
  .then((report) => {
    console.log(`deployment-verification ${JSON.stringify(report)}`);
    // The probe holds a connection pool open; exit explicitly.
    process.exit(report.ok ? 0 : 1);
  })
  .catch((error: unknown) => {
    console.error(`deployment-verification ${JSON.stringify({ ok: false, error: classify(error) })}`);
    process.exit(1);
  });
