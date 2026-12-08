/**
 * Preview deployments may share project secrets with Production. Keep them
 * from accepting writes and from running the two OAuth GET handlers that
 * consume or persist state. Vercel sets `VERCEL_ENV=preview` at build/runtime.
 */

type RuntimeEnvironment = { readonly VERCEL_ENV?: string };

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PREVIEW_MUTATING_GET_PATHS = new Set([
  "/api/auth/google/start",
  "/api/auth/google/callback",
]);

export function isReadOnlyPreview(env?: RuntimeEnvironment): boolean {
  return (env?.VERCEL_ENV ?? process.env.VERCEL_ENV) === "preview";
}

/** True when the request must be stopped before it reaches an app handler. */
export function shouldBlockPreviewRequest(
  method: string,
  pathname: string,
  env?: RuntimeEnvironment,
): boolean {
  if (!isReadOnlyPreview(env)) return false;

  const normalizedMethod = method.toUpperCase();
  if (!SAFE_HTTP_METHODS.has(normalizedMethod)) return true;

  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  // Next.js can route HEAD through GET when a dedicated HEAD handler is absent.
  if (
    (normalizedMethod === "GET" || normalizedMethod === "HEAD") &&
    PREVIEW_MUTATING_GET_PATHS.has(normalizedPath)
  ) {
    return true;
  }
  return false;
}
