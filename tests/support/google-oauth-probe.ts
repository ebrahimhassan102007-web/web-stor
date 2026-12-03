/**
 * Google OAuth probe.
 *
 * `src/lib/security/google-oauth.ts` is a `server-only` module, which plain
 * `tsx --test` cannot import (the marker package throws outside a React
 * Server environment). The behavioural checks therefore run in a child
 * process preloaded with `stub-server-only.cjs`; the parent test asserts on
 * the JSON printed to stdout.
 *
 * Usage: node --import tsx tests/support/google-oauth-probe.ts <config|url|state|origin>
 */
import {
  getAppOrigin,
  googleAuthorizationUrl,
  googleOAuthConfigured,
  oauthStateHash,
} from "../../src/lib/security/google-oauth";

const mode = process.argv[2];

if (mode === "config") {
  process.stdout.write(JSON.stringify({ configured: googleOAuthConfigured() }));
} else if (mode === "url") {
  const href = googleAuthorizationUrl({
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    redirectUri: "https://shop.example.com/api/auth/google/callback",
    state: "s".repeat(43),
    nonce: "n".repeat(43),
    codeChallenge: "c".repeat(43),
  }).toString();
  process.stdout.write(JSON.stringify({ href }));
} else if (mode === "state") {
  const state = "a".repeat(43);
  process.stdout.write(
    JSON.stringify({
      hash: oauthStateHash(state),
      hashAgain: oauthStateHash(state),
      otherStateHash: oauthStateHash("b".repeat(43)),
    }),
  );
} else if (mode === "origin") {
  // Production never derives the callback origin from forwarded headers —
  // only APP_ORIGIN counts (NODE_ENV comes from the spawned environment).
  process.stdout.write(
    JSON.stringify({
      origin: getAppOrigin("http://forwarded-host.example", new Headers()),
    }),
  );
} else {
  throw new Error(`unknown probe mode: ${mode}`);
}
