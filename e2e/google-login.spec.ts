import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { hashPassword } from "../src/lib/security/auth-core";

/**
 * Google sign-in contract (browser proof).
 *
 * The real Google round trip cannot run in CI — there are no Google Cloud
 * credentials here by design (they belong to the account owner). These tests
 * prove every part we own: the button, the exact authorization redirect (or
 * the hard refusal when unconfigured), the callback's state/CSRF defenses,
 * the Arabic error copy, and that the classic email/password path keeps
 * working next to it.
 */

const EMAIL = "google-flow-e2e@example.test";
const PASSWORD = "Google-E2e-Password-123!";
const STATE_COOKIE = "evora_google_oauth_state";
const CALLBACK_PATH = "/api/auth/google/callback";

let provisioned = false;

test.beforeEach(async ({ context, baseURL }) => {
  // Arabic is the product default; pin it the same way visual.spec does so
  // copy assertions run against the Arabic dictionary.
  await context.addCookies([
    { name: "evora_locale", value: "ar", url: baseURL ?? "http://localhost:3200" },
  ]);
  if (provisioned) return;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    // Stale sweep so reruns never inherit half-written state.
    await client.query(
      "delete from pending_two_factor_challenges where user_id in (select id from users where email = $1)",
      [EMAIL],
    );
    await client.query(
      "delete from account_sessions where user_id in (select id from users where email = $1)",
      [EMAIL],
    );
    await client.query(
      "delete from email_verification_codes where user_id in (select id from users where email = $1)",
      [EMAIL],
    );
    await client.query("delete from users where email = $1", [EMAIL]);
    const passwordHash = await hashPassword(PASSWORD);
    await client.query(
      "insert into users (email, password_hash, display_name, email_verified_at) values ($1, $2, $3, now())",
      [EMAIL, passwordHash, "Google E2E"],
    );
  } finally {
    await client.end();
  }
  provisioned = true;
});

test("Google sign-in button is visible on the login page and points at the server-side start", async ({
  page,
}) => {
  await page.goto("/login");
  const googleLink = page.locator('a[href^="/api/auth/google/start"]');
  await expect(googleLink).toBeVisible();
  await expect(googleLink).toContainText("المتابعة باستخدام Google");
  await expect(googleLink).toHaveAttribute("href", /^\/api\/auth\/google\/start\?next=/);
});

test("authorization redirect requests minimal scope + PKCE with no secret — or refuses when unconfigured", async ({
  page,
  baseURL,
}) => {
  const response = await page.request.get("/api/auth/google/start?next=%2Faccount", {
    maxRedirects: 0,
  });
  const location = response.headers()["location"] ?? "";

  if (response.status() === 302) {
    // Configured environment: the browser is sent to Google with exactly the
    // identity scopes, PKCE, and never the client secret.
    const url = new URL(location);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.pathname).toBe("/o/oauth2/v2/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(`${baseURL}/api/auth/google/callback`);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toHaveLength(43);
    expect(url.searchParams.get("nonce")).toHaveLength(43);
    expect(url.searchParams.get("client_secret")).toBeNull();
    if (process.env.GOOGLE_CLIENT_SECRET) {
      expect(location).not.toContain(process.env.GOOGLE_CLIENT_SECRET);
    }
  } else {
    // Unconfigured environment (e.g. CI): the flow must refuse and return to
    // the login page — never redirect to Google with a half-configured flow.
    expect(response.status()).toBe(303);
    expect(location).toContain("/login");
    expect(location).toContain("authError=google_config");
    expect(location).not.toContain("accounts.google.com");
  }
});

test("callback without the state cookie is rejected and lands on the Arabic error", async ({
  page,
}) => {
  await page.goto(`/api/auth/google/callback?state=${"a".repeat(43)}&code=stolen-code`);
  await expect(page).toHaveURL(/\/login\?authError=google_failed/);
  await expect(page.locator('p[role="alert"]')).toContainText(
    "تعذر على Google التحقق من تسجيل الدخول",
  );
});

test("a forged state cookie alone cannot pass: the DB-backed state must exist (OAuth CSRF)", async ({
  page,
}) => {
  // Attacker sets their own state cookie and echoes it in the query — the
  // constant-time compare passes, but no start ever minted this state, so the
  // single-use DB row is missing and the callback must still refuse.
  await page.context().addCookies([
    {
      name: STATE_COOKIE,
      value: "b".repeat(43),
      domain: "localhost",
      path: CALLBACK_PATH,
    },
  ]);
  await page.goto(`/api/auth/google/callback?state=${"b".repeat(43)}&code=attacker-code`);
  await expect(page).toHaveURL(/\/login\?authError=google_failed/);
});

test("the Google-not-configured error copy renders in Arabic on the login page", async ({
  page,
}) => {
  await page.goto("/login?authError=google_config");
  await expect(page.locator('p[role="alert"]')).toContainText(
    "لم يتم إعداد تسجيل الدخول عبر Google بعد.",
  );
});

test("email/password login still works, /account opens, and sign-out ends the session", async ({
  page,
}) => {
  await page.goto("/login");
  await page.fill("#auth-email", EMAIL);
  await page.fill("#auth-password", PASSWORD);
  await page.locator("form:has(#auth-password) button[type=submit]").click();

  await expect(page).toHaveURL(/\/account/);
  const signOut = page.getByRole("button", { name: "تسجيل الخروج", exact: true });
  await expect(signOut).toBeVisible();

  await signOut.click();
  await expect(page).toHaveURL(/\/$/);

  // The session cookie is gone: /account sends the visitor back to login.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
});

test("unauthenticated visitors cannot open /account", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator("#auth-email")).toBeVisible();
});
