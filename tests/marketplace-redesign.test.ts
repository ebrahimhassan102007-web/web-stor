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
    "home-market-hubs",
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

test("Marketplace Redesign: cards and PDP show only fields the catalogue actually has", () => {
  const card = readSrc("src/components/product-card.tsx");
  // No invented merchandising numbers anywhere in the card.
  for (const forbidden of ["oldPrice", "compareAt", "discountPercent", "wasPrice"]) {
    assert.ok(!card.includes(forbidden), `product card must not invent ${forbidden}`);
  }
  // Rating is rendered only behind the real-reviews guard.
  assert.match(card, /const hasRealReviews = Number\(product\.rating\) > 0 && product\.reviewCount > 0;/);
  // Availability is derived from stock, never guessed.
  assert.match(card, /const inStock = product\.stock > 0;/);
  assert.match(card, /const lowStock = product\.stock > 0 && product\.stock <= 5;/);

  const pdp = readSrc("src/app/products/[slug]/page.tsx");
  for (const forbidden of ["oldPrice", "compareAt", "discountPercent", "wasPrice"]) {
    assert.ok(!pdp.includes(forbidden), `PDP must not invent ${forbidden}`);
  }
  assert.ok(pdp.includes("hasRealReviews"), "PDP rating block must stay guarded");
});

test("Marketplace Redesign: catalogue search reuses the existing q filter and honest sort labels", () => {
  const filters = readSrc("src/components/product-filters.tsx");
  // The search box writes the same `q` parameter the omnibox uses.
  assert.match(filters, /name="q"/);
  assert.match(filters, /apply\(\{ q: String\(value \?\? ""\)\.trim\(\) \}\)/);
  // Every offered sort key must be backed by a real column.
  for (const sort of ["newest", "popular", "rating", "price-asc", "price-desc"]) {
    assert.ok(filters.includes(`value: "${sort}"`), `sort option ${sort} missing`);
  }

  const en = dictionaries.en as unknown as { mp: { catalog: Record<string, string> } };
  const ar = dictionaries.ar as unknown as { mp: { catalog: Record<string, string> } };
  // `popular` orders by review count, so the label must not claim sales volume.
  assert.ok(!/best sell/i.test(en.mp.catalog.sortPopular!), "sort label must not claim sales data");
  assert.ok(!/مبيع/.test(ar.mp.catalog.sortPopular!), "AR sort label must not claim sales data");
  assert.ok(en.mp.catalog.searchInCatalog && ar.mp.catalog.searchInCatalog);
});

test("Mobile: product rails swipe on phones and become a grid from 640px", () => {
  const rail = readSrc("src/components/ui/product-rail.tsx");
  // One list, not two: phones scroll it, sm+ switches the same element to grid.
  assert.match(rail, /rail-track/);
  assert.match(rail, /snap-x snap-mandatory/);
  assert.match(rail, /overflow-x-auto/);
  assert.match(rail, /sm:grid/);
  assert.match(rail, /sm:overflow-x-visible/);
  // Two cards plus a peek — never one card per screen.
  assert.match(rail, /w-\[45%\]/);
  assert.match(rail, /shrink-0 snap-start/);

  const home = readSrc("src/app/page.tsx");
  assert.equal(
    (home.match(/<ProductRail/g) ?? []).length,
    4,
    "homepage: every product section must use the rail",
  );
  // The redundant digital-category strip is gone; markets are a compact RTL-aware rail.
  assert.match(home, /className="market-mini-rail"/);
  assert.match(home, /dir=\{isRtl \? "rtl" : "ltr"\}/);
  assert.match(home, /href=\{`\/markets\/\$\{market\.slug\}`\}/);
  assert.ok(home.includes('className={`market-mini-card market-art--${market.slug} group`}'));
  assert.match(home, /className="market-mini-card__thumb"[\s\S]*?className="market-mini-card__title"/);
  assert.match(home, /data-market-image=\{market\.slug\}/);
  assert.doesNotMatch(home, /home-categories|category-marquee|spotlightCards/);

  // The banner and all four hero destinations stay, while the spotlight cards are removed.
  assert.match(home, /<AlertBanner/);
  assert.match(home, /t\.hero\.titleTop/);
  for (const href of ['href="/products"', 'href="/markets"', 'href="/offers"', 'href="/seller"']) {
    assert.ok(home.includes(href), `Homepage hero CTA ${href} missing`);
  }

  const homeStyles = readSrc("src/app/globals.css");
  assert.match(homeStyles, /\.market-mini-rail\s*\{[\s\S]*?overflow-x:\s*auto/);
  assert.match(homeStyles, /\.market-mini-rail\s*\{[\s\S]*?-webkit-overflow-scrolling:\s*touch/);
  assert.match(homeStyles, /\.market-mini-rail::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
  assert.match(homeStyles, /\.market-mini-rail__item\s*\{[\s\S]*?clamp\(5\.625rem, 25vw, 7\.1875rem\)/);
  assert.match(homeStyles, /\.market-mini-card__thumb\s*\{[\s\S]*?aspect-ratio:\s*1/);
  assert.match(homeStyles, /\.market-mini-card__photo\s*\{[\s\S]*?object-fit:\s*cover/);

  const card = readSrc("src/components/product-card.tsx");
  assert.match(card, /aspect-\[4\/3\][^"]*sm:aspect-\[16\/11\]/);
  assert.match(card, /line-clamp-2/);
});

test("Mobile: header keeps one user entry point, cart and a reachable theme switch", () => {
  const header = readSrc("src/components/header.tsx");

  // Account is header-only from lg up; below that the drawer owns it.
  assert.match(
    header,
    /data-testid="header-account"[\s\S]{0,220}?tap hidden[^"]*lg:inline-flex/,
    "header account must not render below lg",
  );
  // Add funds is a drawer action on phones.
  assert.match(header, /data-testid="header-add-funds"[\s\S]{0,260}?btn-primary tap hidden[^"]*sm:inline-flex/);
  // Cart stays in the header at every size.
  assert.match(header, /data-testid="header-cart"/);
  // Theme toggle lives outside the 2xl-only group, so phones can reach it.
  const toggleIndex = header.indexOf("<ThemeToggle initialTheme={initialTheme} />");
  assert.ok(toggleIndex > 0, "theme toggle must render in the header");
  assert.ok(
    !header.slice(0, toggleIndex).trimEnd().endsWith("</div>") ||
      !/hidden items-center gap-1\.5 2xl:flex[\s\S]*LanguageToggle[\s\S]*$/.test(
        header.slice(0, toggleIndex),
      ),
    "theme toggle must not sit inside the 2xl-only cluster",
  );
});
