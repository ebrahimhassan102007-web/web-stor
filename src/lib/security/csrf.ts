import "server-only";
import type { NextRequest } from "next/server";
import { getAuthSecret } from "@/lib/security/auth-core";
import { CSRF_COOKIE, CSRF_HEADER } from "@/lib/security/csrf-constants";
import { verifyDoubleSubmitCsrf } from "@/lib/security/csrf-token";
import { isAllowedOrigin } from "@/lib/security/allowed-origins";

export { CSRF_COOKIE, CSRF_HEADER };

function normalizeConfiguredOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (
      parsed.username || parsed.password || parsed.pathname !== "/" ||
      parsed.search || parsed.hash ||
      (process.env.NODE_ENV === "production" &&
        parsed.protocol !== "https:" &&
        !isLoopbackHostname(parsed.hostname))
    ) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Loopback hosts may be served over plain http even in production — the same
 * rule `google-oauth.ts` already applies to its origin helper — so local and
 * CI production builds (`next start` on http://localhost) can complete the
 * signed double-submit round trip. Anything non-loopback still requires https.
 */
function isLoopbackHostname(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"].includes(hostname);
}

/** Origin validation and a signed double-submit token are both required for every mutation. */
export function verifySameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const supplied = new URL(origin);
    if (supplied.origin !== origin || supplied.username || supplied.password) return false;
    let originValid = false;
    if (process.env.NODE_ENV === "production") {
      // APP_ORIGIN plus the hostnames Vercel itself reports for this deployment:
      // a reviewer opening the generated *.vercel.app URL must be able to sign
      // in, and that hostname is never APP_ORIGIN. A loopback APP_ORIGIN may
      // still be plain http (local/CI `next start`), matching google-oauth.
      originValid =
        isAllowedOrigin(supplied.origin) ||
        supplied.origin === normalizeConfiguredOrigin(process.env.APP_ORIGIN);
    } else {
      const requestUrl = new URL(req.url);
      const trustForwarded = process.env.TRUST_PROXY_IP_HEADERS === "true";
      const servedHost = trustForwarded
        ? (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))
        : requestUrl.host;
      const forwarded = trustForwarded ? req.headers.get("x-forwarded-proto") : null;
      const servedProtocol = forwarded ? `${forwarded.split(",")[0]!.trim()}:` : requestUrl.protocol;
      originValid = Boolean(
        servedHost && !servedHost.includes(",") && servedHost.trim() === servedHost &&
        ["http:", "https:"].includes(servedProtocol) &&
        supplied.host === servedHost && supplied.protocol === servedProtocol,
      );
    }
    if (!originValid) return false;
    return verifyDoubleSubmitCsrf(
      req.cookies.get(CSRF_COOKIE)?.value,
      req.headers.get(CSRF_HEADER),
      getAuthSecret(),
    );
  } catch {
    return false;
  }
}
