import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { hashPassword } from "../src/lib/security/auth-core";

/**
 * Wallet transfer workflow (requirement r):
 * Login → Wallet → Transfer → create order → pending → second order
 * rejected (UI + API) → ops completes the first → create the next one.
 * Plus: Arabic-default RTL + mobile, cross-user 404 (IDOR), client-side
 * status/fee forging ignored, and Idempotency-Key replay.
 */

const PASSWORD = "Transfer-E2E-Passw0rd!";
const TEST_TIMEOUT = 120_000;

let emails: { a: string; b: string };
/** Set by the main workflow; consumed by the cross-user test. */
let orderNumberA: string | null = null;

/** Drive the real login form (server-side session, no shortcuts). */
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.fill("#auth-email", email);
  await page.fill("#auth-password", PASSWORD);
  // Scope to the auth form — the header also contains a search form.
  await page
    .locator('form:has(#auth-password) button[type="submit"]')
    .click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
  // A real session, not just a navigation away from /login.
  await expect(page.locator("#auth-email")).toHaveCount(0);
}

/** Same-origin JSON POST through the page's own CSRF cookie. */
function apiPost(
  page: Page,
  url: string,
  body: Record<string, unknown>,
  idempotencyKey?: string,
) {
  return page.evaluate(
    async ({ url, body, idempotencyKey }) => {
      if (
        !document.cookie
          .split(";")
          .some((part) => part.trim().startsWith("evora_csrf="))
      ) {
        await fetch("/api/auth/csrf", { credentials: "same-origin" });
      }
      const cookie = document.cookie
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith("evora_csrf="));
      const token = cookie
        ? decodeURIComponent(cookie.slice("evora_csrf=".length))
        : "";
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": token,
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: JSON.stringify(body),
        credentials: "same-origin",
      });
      return {
        status: response.status,
        body: (await response.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          replayed?: boolean;
          data?: { order?: { orderNumber: string; status: string; feeMinor: number; totalMinor: number; amountMinor: number } };
        } | null,
      };
    },
    { url, body, idempotencyKey: idempotencyKey ?? null },
  );
}

function apiGet(page: Page, url: string) {
  return page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "same-origin" });
    return {
      status: response.status,
      body: (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { transfers?: unknown[] };
      } | null,
    };
  }, url);
}

/** The only sanctioned path to a terminal state: the local ops CLI. */
function ops(args: string[]) {
  execFileSync(
    "node_modules/.bin/tsx",
    ["scripts/owner-ops.ts", ...args],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: "pipe",
      timeout: 60_000,
    },
  );
}

async function createOrderThroughUi(page: Page, amount: string): Promise<string> {
  await page.goto("/account/wallet/transfers");
  await expect(page.locator('[data-testid="transfer-form"]')).toBeVisible();
  await page.fill("#transfer-amount", amount);
  // Server quote must land before submitting.
  await expect(page.locator('[data-testid="transfer-total"]')).not.toHaveText(
    "—",
    { timeout: 10_000 },
  );
  await page.click('[data-testid="transfer-submit"]');
  const success = page.locator('[data-testid="transfer-success"]');
  await expect(success).toBeVisible({ timeout: 15_000 });
  const text = await success.innerText();
  const match = text.match(/TRF-[A-Z0-9]{10}/);
  expect(match, `success must show an order number in: ${text}`).toBeTruthy();
  return match![0];
}

/**
 * Provision once per run and reuse the SAME accounts for every test:
 * a memoized `beforeEach` keeps all three tests on one identity no matter
 * how the runner schedules suites, and stale accounts from earlier runs
 * are swept at the start instead of mid-run.
 */
test.beforeEach(async () => {
  if (emails) return;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`DELETE FROM users WHERE email LIKE 'transfer-e2e-%'`);
    const passwordHash = await hashPassword(PASSWORD);
    const stamp = Date.now();
    emails = {
      a: `transfer-e2e-a-${stamp}@example.test`,
      b: `transfer-e2e-b-${stamp}@example.test`,
    };
    for (const email of Object.values(emails)) {
      await client.query(
        `INSERT INTO users (email, display_name, password_hash, email_verified_at)
         VALUES ($1, 'Transfer E2E', $2, now())`,
        [email, passwordHash],
      );
    }
  } finally {
    await client.end();
  }
});

test.describe("Wallet transfer orders", () => {
  test("main workflow: create → one-active rejection → ops completion → next order", async ({
    page,
  }) => {
    test.setTimeout(TEST_TIMEOUT);
    await login(page, emails.a);

    // Landing on the wallet hub exposes the transfers entry point.
    await page.goto("/account/wallet");
    await expect(page.locator('a[href="/account/wallet/transfers"]')).toBeVisible();

    // Arabic is the default locale on first visit — the whole flow runs in it.
    await page.goto("/account/wallet/transfers");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "تحويلات المحفظة",
    );

    // Create the first order (server-computed fee and total).
    orderNumberA = await createOrderThroughUi(page, "250");
    const success = page.locator('[data-testid="transfer-success"]');
    await expect(success).toContainText("قيد المراجعة");
    await expect(success).toContainText(
      "لا يمكنك إنشاء طلب تحويل آخر حتى ينتهي هذا الطلب.",
    );
    await expect(success).toContainText(orderNumberA);

    // The one-active rule: the form is replaced by the active banner.
    await expect(page.locator('[data-testid="transfer-active-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="transfer-form"]')).toHaveCount(0);

    // A racing second POST is refused by the API (409), UI included.
    const second = await apiPost(
      page,
      "/api/wallet/transfers",
      {
        source: "vodafone_cash",
        destination: "instapay",
        amountMinor: 30_000,
      },
      `e2e-race-${Date.now()}-0123456789`,
    );
    expect(second.status).toBe(409);
    expect(second.body?.error).toBe("ACTIVE_TRANSFER_EXISTS");
    const details = (second.body as { details?: { orderNumber?: string[] } } | null)
      ?.details;
    expect(details?.orderNumber?.[0]).toBe(orderNumberA);

    // Drive the first order to completion through the ops CLI only.
    ops(["transfers", "advance", orderNumberA, "--to=under_review", "--note", "e2e review"]);
    ops(["transfers", "advance", orderNumberA, "--to=processing", "--note", "e2e processing"]);
    ops(["transfers", "advance", orderNumberA, "--to=completed", "--note", "e2e done"]);

    // With the first order terminal, the form returns and the next one opens.
    await page.goto("/account/wallet/transfers");
    await expect(page.locator('[data-testid="transfer-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="transfer-active-banner"]')).toHaveCount(0);
    const secondOrder = await createOrderThroughUi(page, "120");
    expect(secondOrder).not.toBe(orderNumberA);

    // History lists both requests with their statuses.
    await page.goto("/account/wallet/transfers");
    await expect(page.locator('[data-testid="transfer-row"]')).toHaveCount(2);
    await expect(
      page.locator('[data-testid="transfer-active-banner"]'),
    ).toBeVisible();
  });

  test("idempotency, client-side forging, and cross-user IDOR", async ({ page }) => {
    test.setTimeout(TEST_TIMEOUT);
    await login(page, emails.b);

    // Forged status/fee/owner fields are stripped — the server decides.
    const key = `e2e-idem-${Date.now()}-0123456789`;
    const forged = await apiPost(
      page,
      "/api/wallet/transfers",
      {
        source: "orange_cash",
        destination: "instapay",
        amountMinor: 75_000,
        status: "completed",
        feeMinor: 0,
        totalMinor: 1,
        userId: "00000000-0000-0000-0000-000000000000",
        orderNumber: "TRF-FORGED001",
      },
      key,
    );
    expect(forged.status).toBe(201);
    const created = forged.body?.data?.order;
    expect(created).toBeTruthy();
    expect(created!.status).toBe("pending");
    expect(created!.orderNumber).not.toBe("TRF-FORGED001");
    expect(created!.feeMinor).toBeGreaterThan(0);
    expect(created!.totalMinor).toBe(created!.amountMinor + created!.feeMinor);

    // Duplicate POST with the same Idempotency-Key replays the same order.
    const replay = await apiPost(
      page,
      "/api/wallet/transfers",
      {
        source: "orange_cash",
        destination: "instapay",
        amountMinor: 75_000,
        status: "completed",
        feeMinor: 0,
        totalMinor: 1,
      },
      key,
    );
    expect(replay.status).toBe(200);
    expect(
      (replay.body?.data as { replayed?: boolean } | undefined)?.replayed,
    ).toBe(true);
    expect(replay.body?.data?.order?.orderNumber).toBe(created!.orderNumber);

    // Exactly one order exists for this user despite two POSTs.
    const list = await apiGet(page, "/api/wallet/transfers");
    expect(list.status).toBe(200);
    expect(list.body?.data?.transfers).toHaveLength(1);

    // A fresh key while the first is active → 409 (one-active rule).
    const third = await apiPost(
      page,
      "/api/wallet/transfers",
      { source: "vodafone_cash", destination: "instapay", amountMinor: 60_000 },
      `e2e-active-${Date.now()}-0123456789`,
    );
    expect(third.status).toBe(409);
    expect(third.body?.error).toBe("ACTIVE_TRANSFER_EXISTS");

    // IDOR: user B cannot read user A's order. The API answers a strict
    // 404; the page renders the not-found view and must not leak a single
    // field of the foreign order (Next streams the shell, so the page
    // status may already be 200 — content is the security boundary).
    expect(orderNumberA, "workflow test must run first").toBeTruthy();
    const pageResponse = await page.goto(
      `/account/wallet/transfers/${orderNumberA}`,
    );
    expect([200, 404]).toContain(pageResponse?.status());
    const h1 = (await page.locator("h1").first().textContent()) ?? "";
    expect(h1).toMatch(/غير موجودة|Not Found/i);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain(orderNumberA);
    expect(bodyText).not.toContain("قيد المراجعة");

    const api = await apiGet(page, `/api/wallet/transfers/${orderNumberA}`);
    expect(api.status).toBe(404);
    expect(api.body?.error).toBe("TRANSFER_NOT_FOUND");
  });

  test("Arabic RTL default, homepage departments and mobile layout", async ({
    page,
  }) => {
    test.setTimeout(TEST_TIMEOUT);
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, emails.b);

    // First visit → Arabic, RTL intact.
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    // Amazon-style top-level departments: Digital Store / Wallet / Products.
    for (const key of ["digital", "wallet", "products"]) {
      await expect(page.locator(`[data-testid="department-${key}"]`)).toBeVisible();
    }
    await expect(
      page.locator('[data-testid="department-wallet"]'),
    ).toHaveAttribute("href", "/account/wallet");

    // No horizontal overflow on the homepage.
    let overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Wallet hub links to transfers; the transfers page renders in RTL.
    await page.goto("/account/wallet");
    await expect(page.locator('a[href="/account/wallet/transfers"]')).toBeVisible();

    await page.goto("/account/wallet/transfers");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // User B still has an active request → banner instead of the form.
    await expect(
      page.locator('[data-testid="transfer-active-banner"]'),
    ).toBeVisible();

    overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
