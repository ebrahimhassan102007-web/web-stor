/**
 * Which origins may send a mutating request.
 *
 * `APP_ORIGIN` is the canonical public origin, but Vercel serves every
 * deployment under more than one hostname (`<project>.vercel.app`, the
 * deployment URL, the branch URL). A request that arrives on one of those
 * hostnames carries that hostname in `Origin`, so comparing against
 * `APP_ORIGIN` alone rejects every sign-in, cart and checkout POST with a CSRF
 * failure — a 403 that looks like a broken app rather than a config mismatch.
 *
 * The platform tells the deployment which hostnames are its own, so those are
 * accepted too. Matching is exact: a look-alike host such as
 * `evora-preview.attacker.vercel.app` is never accepted, and nothing outside
 * a `VERCEL_*` value or `APP_ORIGIN` is trusted.
 */

export type OriginEnv = Record<string, string | undefined>;

/** Vercel exposes these as bare hostnames, without a scheme. */
const DEPLOYMENT_HOST_VARIABLES = [
  "VERCEL_URL",
  "VERCEL_BRANCH_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
] as const;

/** A configured HTTPS origin, or the exact local HTTP origin used by smoke tests. */
export function normalizeOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const localHttp = parsed.protocol === "http:" && parsed.hostname === "localhost";
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      (parsed.protocol !== "https:" && !localHttp)
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/** Every origin this deployment answers on, canonical origin first. */
export function allowedOrigins(env: OriginEnv = process.env): Set<string> {
  const origins = new Set<string>();

  const configured = normalizeOrigin(env.APP_ORIGIN?.trim());
  if (configured) origins.add(configured);

  for (const name of DEPLOYMENT_HOST_VARIABLES) {
    const raw = env[name]?.trim();
    if (!raw) continue;
    const host = raw.replace(/^https?:\/\//i, "").replace(/\/$/, "");
    // A hostname only: no path, credentials, port juggling or wildcard.
    if (!/^[a-z0-9.-]+$/i.test(host) || host.includes("..")) continue;
    origins.add(`https://${host}`);
  }

  return origins;
}

/** True when `origin` is exactly one of the origins above. */
export function isAllowedOrigin(origin: string, env: OriginEnv = process.env): boolean {
  return allowedOrigins(env).has(origin);
}
