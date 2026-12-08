import { expect, test, type Page } from "@playwright/test";

const markets = [
  { slug: "gaming", en: "Gaming", ar: "الجيمينج" },
  { slug: "homes", en: "Homes", ar: "العقارات والمنازل" },
  { slug: "tech", en: "Tech", ar: "التقنية والإلكترونيات" },
  { slug: "furniture", en: "Furniture", ar: "الأثاث" },
  { slug: "vehicles", en: "Vehicles", ar: "السيارات والمركبات" },
  { slug: "services", en: "Services", ar: "الخدمات" },
  { slug: "fashion", en: "Fashion", ar: "الأزياء" },
  { slug: "digital", en: "Digital", ar: "المنتجات الرقمية" },
] as const;

const localOrigin = "http://localhost:3100";

async function useLocale(page: Page, locale: "ar" | "en") {
  await page.context().addCookies([
    { name: "evora_locale", value: locale, url: localOrigin },
  ]);
}

test("homepage presents all eight markets and every market card opens its own honest preview", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await useLocale(page, "en");
  await page.goto("/");

  const directory = page.getByTestId("home-market-hubs");
  const cards = directory.locator("[data-market-card]");
  await expect(cards).toHaveCount(markets.length);
  await expect(directory.getByRole("heading", { name: "Explore the eight markets" })).toBeVisible();

  for (const market of markets) {
    const card = directory.locator(`[data-market-card="${market.slug}"]`);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", `/markets/${market.slug}`);
    await expect(card).toHaveText(market.en);

    const image = card.locator(`[data-market-image="${market.slug}"]`);
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", `/markets/${market.slug}.webp`);
    await expect.poll(
      () => image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
      { message: `${market.slug} market photograph should load and decode` },
    ).toBeGreaterThan(0);
  }

  await page.screenshot({ path: "docs/evidence/markets-home-en.png", fullPage: true });

  for (const market of markets) {
    const response = await page.goto(`/markets/${market.slug}`);
    expect(response?.status(), `status for /markets/${market.slug}`).toBeLessThan(400);
    await expect(page.locator("main h1").first()).toHaveText(market.en);
    await expect(page.getByTestId("market-empty-state")).toBeVisible();
    const filters = page.locator("fieldset.market-filter-controls");
    // Playwright reported the fieldset itself enabled even though the mounted
    // DOM has its native disabled flag. Verify that flag and inspect the actual
    // controls' effective :disabled state inherited from the fieldset.
    expect(await filters.evaluate((node) => (node as HTMLFieldSetElement).disabled)).toBe(true);
    await expect(filters).toHaveAttribute("disabled", "");
    const filterControls = await filters
      .locator("input, select, textarea, button")
      .evaluateAll((controls) =>
        controls.map((control) => ({
          tagName: control.tagName.toLowerCase(),
          disabled: control.matches(":disabled"),
        })),
      );
    expect(filterControls.map((control) => control.tagName)).toEqual(
      expect.arrayContaining(["input", "select"]),
    );
    expect(
      filterControls.filter((control) => !control.disabled),
      `every mounted filter control should be disabled: ${filterControls
        .map((control) => `${control.tagName}=${control.disabled}`)
        .join(", ")}`,
    ).toEqual([]);
    await expect(page.getByText("No live listings in this market yet")).toBeVisible();
    await expect(page.locator("[data-live-listing], [data-price]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Explore all markets/ }).first()).toHaveAttribute("href", "/markets");
    if (market.slug === "digital") {
      await expect(page.getByTestId("market-digital-catalog-link")).toHaveAttribute("href", "/products");
    }
    await page.screenshot({ path: `docs/evidence/market-${market.slug}-en.png`, fullPage: true });
  }
});

test("Arabic market routes stay RTL and fit phone widths without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await useLocale(page, "ar");

  for (const market of markets) {
    const response = await page.goto(`/markets/${market.slug}`);
    expect(response?.status(), `status for /markets/${market.slug}`).toBeLessThan(400);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("main h1").first()).toHaveText(market.ar);
    await expect(page.getByTestId("market-empty-state")).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `horizontal overflow on /markets/${market.slug} at 390px`).toBeLessThanOrEqual(1);
  }

  for (const width of [375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");

    const directory = page.getByTestId("home-market-hubs");
    const strip = page.getByTestId("home-market-scroll");
    const cards = directory.locator("[data-market-card]");
    await expect(cards).toHaveCount(markets.length);
    await expect(strip).toHaveAttribute("dir", "rtl");
    await expect(strip).toHaveCSS("overflow-x", "auto");
    await expect(cards.first()).toHaveText(markets[0].ar);

    const cardWidths = await cards.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().width),
    );
    for (const cardWidth of cardWidths) {
      expect(cardWidth, `mini-card width at ${width}px`).toBeGreaterThanOrEqual(90);
      expect(cardWidth, `mini-card width at ${width}px`).toBeLessThanOrEqual(115);
    }

    const stripCanScroll = await strip.evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(stripCanScroll, `market strip should scroll at ${width}px`).toBe(true);

    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(homeOverflow, `homepage horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.screenshot({ path: "docs/evidence/markets-home-ar-mobile.png", fullPage: true });
});

test("desktop market directory and new navigation destination work", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await useLocale(page, "en");
  await page.goto("/markets");
  await expect(page.locator("main h1")).toContainText("Eight markets");
  await expect(page.locator("[data-market-card]")).toHaveCount(8);

  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(desktopOverflow).toBeLessThanOrEqual(1);

  await page.goto("/");
  const marketNav = page.locator('header a[href="/markets"]').first();
  await expect(marketNav).toBeVisible();
  await marketNav.click();
  await expect(page).toHaveURL(/\/markets$/);

  const missing = await page.goto("/markets/not-a-market");
  expect(missing?.status()).toBe(404);
});

test("sign-in screen and Google entry point render without starting an OAuth write", async ({ page }) => {
  await useLocale(page, "en");
  const response = await page.goto("/login");
  expect(response?.status()).toBeLessThan(400);
  await expect(page.locator("main h1").first()).toBeVisible();
  const googleEntry = page.locator('a[href^="/api/auth/google/start"]');
  await expect(googleEntry).toBeVisible();
  expect(await googleEntry.getAttribute("href")).toContain("/api/auth/google/start");
  // Do not click the OAuth endpoint: it creates one-time state in PostgreSQL.
});

test("health status matches database availability while public markets remain usable", async ({ page }) => {
  const health = await page.request.get("/api/health");
  const healthBody = await health.json();
  const databaseState = healthBody.data.database;

  expect(["ok", "unavailable"]).toContain(databaseState);
  expect(health.status()).toBe(databaseState === "ok" ? 200 : 503);
  // This CI suite is wired to a live disposable PostgreSQL service; runs
  // without a configured database must instead fail closed with 503.
  expect(databaseState).toBe(process.env.DATABASE_URL?.trim() ? "ok" : "unavailable");

  const response = await page.goto("/markets/gaming");
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId("market-empty-state")).toBeVisible();
});
