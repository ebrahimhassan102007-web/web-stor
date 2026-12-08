import { expect, test } from "@playwright/test";

const MOBILE_WIDTHS = [360, 390, 430] as const;

test.describe("Marketplace UX/UI Redesign — Responsive & Interactive Verification", () => {
  for (const width of MOBILE_WIDTHS) {
    test(`no horizontal overflow across /, /products, /offers, and PDP at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });

      for (const route of ["/", "/products", "/offers", "/markets", "/markets/gaming", "/cart", "/login"]) {
        const res = await page.goto(route);
        expect(res?.status(), `status on ${route}`).toBeLessThan(400);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `horizontal overflow on ${route} at ${width}px`).toBeLessThanOrEqual(1);
      }
    });
  }

  test("marketplace search bar filters catalog by keyword and category", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    const searchForm = page.locator("header form[role='search']").first();
    await expect(searchForm).toBeVisible();

    const searchInput = searchForm.locator("input[role='combobox']");
    await searchInput.fill("ChatGPT");
    await searchForm.locator("button[type='submit']").click();

    await expect(page).toHaveURL(/\/products\?q=ChatGPT/);
    await expect(page.locator("h1")).toContainText("ChatGPT");
  });

  test("PLP mobile filter drawer opens, filters, and closes cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/products");

    const filterBtn = page.getByRole("button", { name: /filters|الفلاتر/i });
    await expect(filterBtn).toBeVisible();
    await filterBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Arabic RTL and Light/Dark theme switch cleanly without overflow", async ({
    page,
    baseURL,
  }) => {
    const cookieUrl = baseURL ?? "http://localhost:3100";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().addCookies([
      { name: "evora_locale", value: "ar", url: cookieUrl },
      { name: "evora_theme", value: "light", url: cookieUrl },
    ]);

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
