import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  absoluteSiteUrl,
  buildBreadcrumbStructuredData,
  buildProductStructuredData,
  buildPublicSitemap,
  canonicalMetadata,
  getSiteOrigin,
  MAX_SITEMAP_URLS,
  PUBLIC_SITEMAP_PATHS,
  serializeJsonLd,
} from "../src/lib/seo";

const readSource = (relativePath: string) =>
  readFileSync(path.join(process.cwd(), relativePath), "utf8");

const productionEnv = {
  NODE_ENV: "production",
  APP_ORIGIN: "https://store.example",
} as const;

test("canonical origins must be explicit and production origins must use HTTPS", () => {
  assert.equal(getSiteOrigin(productionEnv), "https://store.example");
  assert.equal(
    getSiteOrigin({ NODE_ENV: "production", APP_ORIGIN: "http://store.example" }),
    null,
  );
  assert.equal(
    getSiteOrigin({ NODE_ENV: "production", APP_ORIGIN: "http://localhost:3100" }),
    "http://localhost:3100",
  );
  assert.equal(
    getSiteOrigin({ NODE_ENV: "production", APP_ORIGIN: "https://store.example/shop" }),
    null,
  );
  assert.equal(
    getSiteOrigin({ NODE_ENV: "production", APP_ORIGIN: "https://user:pass@store.example" }),
    null,
  );
  assert.equal(getSiteOrigin({ NODE_ENV: "production" }), null);
});

test("absolute URLs and canonical metadata never trust request-supplied hosts", () => {
  assert.equal(
    absoluteSiteUrl("/products/example", productionEnv),
    "https://store.example/products/example",
  );
  assert.equal(
    absoluteSiteUrl("//attacker.example/products", productionEnv),
    null,
  );
  assert.equal(
    absoluteSiteUrl("https://attacker.example/products", productionEnv),
    null,
  );
  assert.deepEqual(canonicalMetadata("/faq", productionEnv), {
    alternates: { canonical: "https://store.example/faq" },
  });
  assert.deepEqual(canonicalMetadata("/faq", { NODE_ENV: "production" }), {});
});

test("the public sitemap includes only indexable paths, approved market slugs, and public products", () => {
  const entries = buildPublicSitemap({
    productSlugs: ["chatgpt-pro-1mo", "chatgpt-pro-1mo", "../admin", "<script>"],
    marketSlugs: ["digital", "digital", "../admin"],
    env: productionEnv,
  });
  const urls = entries.map(({ url }) => url);

  assert.ok(urls.includes("https://store.example/products/chatgpt-pro-1mo"));
  assert.ok(urls.includes("https://store.example/markets/digital"));
  assert.equal(urls.filter((url) => url === "https://store.example/markets/digital").length, 1);
  assert.ok(!urls.some((url) => url.includes("support-bot")));
  assert.ok(!urls.some((url) => url.includes("/account") || url.includes("/admin")));
  assert.ok(urls.every((url) => url.startsWith("https://store.example/")));
  assert.ok(PUBLIC_SITEMAP_PATHS.includes("/markets"));
  assert.equal((PUBLIC_SITEMAP_PATHS as readonly string[]).includes("/support-bot"), false);
});

test("the sitemap stays within the protocol URL limit", () => {
  const productSlugs = Array.from({ length: MAX_SITEMAP_URLS + 1 }, (_, index) => `item-${index}`);
  const entries = buildPublicSitemap({ productSlugs, marketSlugs: [], env: productionEnv });

  assert.equal(entries.length, MAX_SITEMAP_URLS);
  assert.equal(entries[MAX_SITEMAP_URLS - 1]?.url, "https://store.example/products/item-49989");
  assert.deepEqual(
    buildPublicSitemap({ productSlugs: ["one"], marketSlugs: [] }),
    [],
    "without a configured canonical origin, do not emit invalid relative sitemap locations",
  );
});

test("sitemap generation is request-time and product slugs exclude synthetic preview catalogue rows", () => {
  const sitemap = readSource("src/app/sitemap.ts");
  const robots = readSource("src/app/robots.ts");
  const catalog = readSource("src/lib/catalog.ts");
  const routeFunction = catalog.slice(
    catalog.indexOf("export async function getPublicProductSlugs"),
    catalog.indexOf("export async function getCategoriesWithCounts"),
  );

  assert.match(sitemap, /dynamic = "force-dynamic"/);
  assert.match(sitemap, /getPublicProductSlugs\(productLimit\)/);
  assert.match(robots, /dynamic = "force-dynamic"/);
  assert.match(robots, /absoluteSiteUrl\("\/sitemap\.xml"\)/);
  assert.match(routeFunction, /where\(PUBLIC_PRODUCT_VISIBILITY\)/);
  assert.match(routeFunction, /if \(!Number\.isInteger\(limit\).*!hasDatabase\(\)\) return \[\]/);
  assert.doesNotMatch(routeFunction, /previewProducts|SEED_PRODUCTS/);
});

test("JSON-LD is HTML-safe and Product markup does not imply checkout, stock, or review claims", () => {
  const product = buildProductStructuredData({
    name: "</script><script>alert(1)</script>",
    description: "Gift card & subscription",
    category: "Digital",
    url: "https://store.example/products/example",
    imageUrl: "https://store.example/images/example.webp",
  });
  const serialized = serializeJsonLd(product);
  const parsed = JSON.parse(serialized) as Record<string, unknown>;

  assert.doesNotMatch(serialized, /[<>&]/);
  assert.equal(parsed.name, "</script><script>alert(1)</script>");
  assert.equal(parsed["@type"], "Product");
  assert.ok(!("offers" in parsed));
  assert.ok(!("aggregateRating" in parsed));
  assert.ok(!("availability" in parsed));

  const breadcrumbs = buildBreadcrumbStructuredData([
    { name: "Home", url: "https://store.example/" },
    { name: "Products", url: "https://store.example/products" },
  ]);
  assert.deepEqual(breadcrumbs.itemListElement.map((item) => item.position), [1, 2]);
});

test("the JSON-LD scripts carry the request nonce required by the strict CSP", () => {
  const layout = readSource("src/app/layout.tsx");
  const productPage = readSource("src/app/products/[slug]/page.tsx");

  assert.match(layout, /requestHeaders\.get\("x-nonce"\)/);
  assert.match(layout, /nonce=\{nonce\}/);
  assert.match(productPage, /requestHeaders|\(await headers\(\)\)\.get\("x-nonce"\)/);
  assert.match(productPage, /nonce=\{nonce\}/);
  assert.match(productPage, /type="application\/ld\+json"/);
});
