import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

const ROUTE_BOUNDARIES: { file: string; titleAr: string; titleEn: string }[] = [
  { file: "src/app/cart/error.tsx", titleAr: "تعذّر تحميل السلة", titleEn: "Your cart failed to load" },
  { file: "src/app/checkout/error.tsx", titleAr: "تعذّر تحميل صفحة الدفع", titleEn: "Checkout failed to load" },
  { file: "src/app/account/error.tsx", titleAr: "تعذّر تحميل لوحة الحساب", titleEn: "Your account failed to load" },
  { file: "src/app/products/error.tsx", titleAr: "تعذّر تحميل المتجر", titleEn: "The store failed to load" },
  { file: "src/app/seller/error.tsx", titleAr: "تعذّر تحميل مساحة التاجر", titleEn: "Seller workspace failed to load" },
  { file: "src/app/offers/error.tsx", titleAr: "تعذّر تحميل العروض", titleEn: "Offers failed to load" },
];

test("every dynamic storefront/account route ships a client error boundary", () => {
  for (const route of ROUTE_BOUNDARIES) {
    assert.ok(existsSync(path.join(root, route.file)), `${route.file} must exist`);
    const src = read(route.file);
    assert.match(src, /^"use client";/, `${route.file} must be a client component`);
    assert.match(src, /ErrorFallback/, `${route.file} must render the shared fallback`);
    assert.match(src, /reset/, `${route.file} must wire the reset action`);
    assert.ok(
      src.includes(route.titleAr) && src.includes(route.titleEn),
      `${route.file} must carry bilingual route-specific titles`,
    );
  }
});

test("shared error fallback is bilingual, announced, and provider-independent", () => {
  const src = read("src/components/error-fallback.tsx");
  assert.match(src, /^"use client";/);
  // Robustness pin: the fallback renders even when locale providers failed.
  assert.ok(!src.includes("useI18n"), "must not depend on locale context");
  assert.ok(!src.includes("useContext"), "must not depend on any context");
  assert.match(src, /role="alert"/, "screen readers must announce the failure");
  // Arabic first (app default) with English right beside it.
  assert.match(src, /إعادة المحاولة · Try again/);
  assert.match(src, /الصفحة الرئيسية · Home/);
  assert.match(src, /تعذّر تحميل الصفحة/, "Arabic default title present");
  assert.match(src, /This page failed to load/, "English fallback title present");
  assert.match(src, /onClick=\{reset\}/, "retry button must invoke reset");
  assert.match(src, /Technical details/, "developers/support can read the cause");
});

test("global-error replaces the root layout self-contained (html/body, no providers)", () => {
  const src = read("src/app/global-error.tsx");
  assert.match(src, /^"use client";/);
  assert.match(src, /<html lang="ar" dir="rtl">/, "must render its own document shell");
  assert.match(src, /<\/html>/);
  assert.match(src, /role="alert"/);
  assert.match(src, /إعادة المحاولة · Try again/);
  assert.match(src, /onClick=\{reset\}/);
  // No imports at all: styles and copy must survive a broken root layout.
  assert.ok(
    !src.includes("import "),
    "global-error must not import anything (root layout may be what failed)",
  );
});
