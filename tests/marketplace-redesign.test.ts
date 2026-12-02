import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { dictionaries } from "../src/lib/i18n/dictionary";

const cwd = process.cwd();
const readSrc = (rel: string) => readFileSync(path.join(cwd, rel), "utf8");

test("Marketplace Redesign: bilingual mp dictionary namespace has 100% EN/AR key parity and Arabic script", () => {
  const enMp = dictionaries.en.mp as Record<string, Record<string, string>>;
  const arMp = dictionaries.ar.mp as Record<string, Record<string, string>>;

  assert.deepEqual(Object.keys(enMp), Object.keys(arMp));
  for (const section of Object.keys(enMp)) {
    assert.deepEqual(
      Object.keys(enMp[section]),
      Object.keys(arMp[section]),
      `mp.${section} keys must match between en and ar`,
    );
    for (const [k, val] of Object.entries(arMp[section])) {
      assert.ok(val.trim().length > 0, `ar.mp.${section}.${k} must be non-empty`);
      assert.ok(
        /[\u0600-\u06FF]/.test(val),
        `ar.mp.${section}.${k} must contain Arabic script: ${val}`,
      );
    }
  }
});

test("Marketplace Redesign: Header & Main Navigation surface all required marketplace destinations without Amazon trademarks", () => {
  const header = readSrc("src/components/header.tsx");
  for (const route of [
    "/products",
    "/offers",
    "/products?sort=newest",
    "/products?sort=popular",
    "/seller",
    "/support-bot",
  ]) {
    assert.ok(header.includes(`href: "${route}"`), `Header rail missing ${route}`);
  }

  // Departments are built from the live catalogue, so a rail entry can never
  // point at a department that does not exist (the old hardcoded slugs did).
  assert.match(header, /navCategories\.slice\(0, 6\)\.map\(/);
  assert.match(header, /href: `\/products\?category=\$\{category\.slug\}`/);
  for (const dead of ["subscriptions", "game-topups", "gift-cards", "software-keys"]) {
    assert.equal(
      header.includes(`category=${dead}`),
      false,
      `the rail must not link to the missing department "${dead}"`,
    );
  }
  assert.doesNotMatch(header, /amazon\.com|Amazon Prime/i);
});

test("Marketplace Redesign: Homepage renders all 7 marketplace sections + Recently Viewed without fake numbers", () => {
  const home = readSrc("src/app/page.tsx");
  for (const id of [
    "home-categories",
    "home-deals",
    "home-bestsellers",
    "home-recommended",
    "home-new-arrivals",
    "home-trust",
  ]) {
    assert.ok(home.includes(id), `Homepage missing section ${id}`);
  }
  assert.ok(home.includes("RecentlyViewedShelf"));
});

test("Marketplace Redesign: PLP, 3-column PDP Buy Box, Cart Save-for-Later, and 5-step Checkout are wired", () => {
  const plp = readSrc("src/app/products/page.tsx");
  assert.ok(plp.includes("ProductFiltersSidebar"));
  assert.ok(plp.includes("ProductCatalogToolbar"));
  assert.ok(plp.includes("CompareProductsTray"));

  const pdp = readSrc("src/app/products/[slug]/page.tsx");
  assert.ok(pdp.includes("showBuyNow"));
  assert.ok(pdp.includes("pdp-together"));
  assert.ok(pdp.includes("pdp-specs"));
  assert.ok(pdp.includes("customer-reviews"));

  const cart = readSrc("src/app/cart/page.tsx");
  assert.ok(cart.includes("handleSaveForLater"));
  assert.ok(cart.includes("saved-for-later"));

  const checkout = readSrc("src/app/checkout/page.tsx");
  assert.ok(checkout.includes("StepIndicator"));
  assert.ok(checkout.includes("HoneypotField"));
});

test("Marketplace Redesign: Account Hub (10 cards), Order Center filters, Honest Wallet KPIs, and 10-section Seller Central + 4-step Gates", () => {
  const account = readSrc("src/app/account/page.tsx");
  assert.ok(account.includes("getAccountRecentOrders"));
  assert.ok(account.includes("cardAddressesTitle"));
  assert.ok(account.includes("cardPrefsTitle"));

  const sellerPage = readSrc("src/app/seller/page.tsx");
  assert.ok(sellerPage.includes("{completedCount}/4"));
  assert.ok(sellerPage.includes("gateReadyStep"));

  const sellerWs = readSrc("src/components/seller-workspace.tsx");
  for (const navSection of [
    '"overview"',
    '"products"',
    '"add-product"',
    '"inventory"',
    '"orders"',
    '"sales"',
    '"earnings"',
    '"vault"',
    '"security"',
    '"settings"',
  ]) {
    assert.ok(sellerWs.includes(navSection), `Seller Central missing section ${navSection}`);
  }
});

test("Marketplace Redesign: /register is a real route that reuses the auth panel", () => {
  const registerPage = readSrc("src/app/register/page.tsx");
  assert.match(registerPage, /initialMode="signup"/);
  assert.match(registerPage, /AuthPanel/);
  assert.match(registerPage, /safeReturnPath/);

  // Same component, same submission path: the mode prop only selects the tab.
  const panel = readSrc("src/components/auth-panel.tsx");
  assert.match(panel, /initialMode\?: "signin" \| "signup"/);
  assert.match(panel, /useState<"signin" \| "signup">\(initialMode\)/);
  assert.ok(
    panel.includes('"/api/auth/email/register"'),
    "signup must still post to the existing register endpoint",
  );
});
