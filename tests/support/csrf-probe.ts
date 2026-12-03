/**
 * CSRF origin probe.
 *
 * `src/lib/security/csrf.ts` is `server-only`, so the origin policy runs in a
 * child process preloaded with `stub-server-only.cjs`. Each spawn fixes
 * NODE_ENV/APP_ORIGIN/AUTH_SECRET, builds a signed double-submit token, and
 * prints one JSON result per scenario. The parent test asserts on stdout.
 *
 * Usage: node --import tsx tests/support/csrf-probe.ts
 */
import { NextRequest } from "next/server";
import { verifySameOrigin } from "../../src/lib/security/csrf";
import { CSRF_COOKIE, CSRF_HEADER, createCsrfToken } from "../../src/lib/security/csrf-token";

const secret = process.env.AUTH_SECRET ?? "";
const token = createCsrfToken(secret);
const otherToken = createCsrfToken(secret);

function check(origin: string | null, headerToken: string | null = token): boolean {
  const headers: Record<string, string> = { cookie: `${CSRF_COOKIE}=${token}` };
  if (origin !== null) headers["origin"] = origin;
  if (headerToken !== null) headers[CSRF_HEADER] = headerToken;
  const request = new NextRequest("http://localhost:3100/account", { headers });
  return verifySameOrigin(request);
}

const appOrigin = process.env.APP_ORIGIN ?? "";

const results = {
  appOrigin,
  sameOrigin: check(appOrigin),
  wrongPort: check(`http://${new URL(appOrigin).hostname}:${Number(new URL(appOrigin).port || 80) + 1}`),
  crossOrigin: check("https://evil.example"),
  missingOrigin: check(null),
  missingHeader: check(appOrigin, null),
  mismatchedToken: check(appOrigin, otherToken),
};

process.stdout.write(JSON.stringify(results));
