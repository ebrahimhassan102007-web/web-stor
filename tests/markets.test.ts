import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { getMarketBySlug, MARKETS } from "../src/lib/markets";

const readSource = (relativePath: string) =>
  readFileSync(path.join(process.cwd(), relativePath), "utf8");

const expectedSlugs = [
  "gaming",
  "homes",
  "tech",
  "furniture",
  "vehicles",
  "services",
  "fashion",
  "digital",
];

test("market directory contains the eight requested bilingual market hubs", () => {
  assert.equal(MARKETS.length, 8);
  assert.deepEqual(MARKETS.map((market) => market.slug), expectedSlugs);

  for (const market of MARKETS) {
    assert.ok(market.name.trim().length > 0, `${market.slug} needs an English title`);
    assert.ok(/[\u0600-\u06FF]/.test(market.nameAr), `${market.slug} needs an Arabic title`);
    assert.ok(market.description.trim().length > 0, `${market.slug} needs an English description`);
    assert.ok(/[\u0600-\u06FF]/.test(market.descriptionAr), `${market.slug} needs an Arabic description`);
    assert.ok(market.filters.length >= 2, `${market.slug} needs tailored filter facets`);
    for (const filter of market.filters) {
      assert.ok(filter.options.length >= 2, `${market.slug}/${filter.name} needs choices`);
      assert.ok(/[\u0600-\u06FF]/.test(filter.nameAr), `${market.slug}/${filter.name} needs an Arabic label`);
    }
  }
});

test("every market is wired to one optimized local WebP photograph", () => {
  const marketDirectory = path.join(process.cwd(), "public/markets");
  const webpFiles = readdirSync(marketDirectory)
    .filter((file) => file.endsWith(".webp"))
    .sort();

  assert.deepEqual(
    webpFiles,
    expectedSlugs.map((slug) => `${slug}.webp`).sort(),
    "the public market image directory must contain exactly one WebP per market",
  );
  assert.equal(new Set(MARKETS.map((market) => market.image)).size, MARKETS.length);

  for (const market of MARKETS) {
    assert.equal(market.image, `/markets/${market.slug}.webp`);
    const bytes = readFileSync(path.join(process.cwd(), "public", market.image.slice(1)));
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF", `${market.slug} has a RIFF WebP container`);
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP", `${market.slug} is WebP`);
    assert.ok(bytes.length < 250_000, `${market.slug} should remain web-optimized`);
  }

  const card = readSource("src/components/market-card.tsx");
  assert.match(card, /src={market\.image}/);
  assert.match(card, /data-market-image={market\.slug}/);
  assert.match(card, /sizes="\(min-width: 1280px\) 25vw/);
  assert.match(card, /unoptimized/);
});

test("market lookup is exact and unknown routes fail closed", () => {
  for (const market of MARKETS) assert.equal(getMarketBySlug(market.slug), market);
  assert.equal(getMarketBySlug("../admin"), undefined);
  assert.equal(getMarketBySlug("Gaming"), undefined);
  assert.equal(getMarketBySlug("not-a-market"), undefined);
});

test("homepage, header, footer and sitemap expose the market directory while preserving catalogue routes", () => {
  const home = readSource("src/app/page.tsx");
  const header = readSource("src/components/header.tsx");
  const footer = readSource("src/components/footer.tsx");
  const sitemap = readSource("src/app/sitemap.ts");

  assert.match(home, /data-testid="home-market-hubs"/);
  assert.match(home, /MARKETS\.map\(/);
  assert.match(home, /className="market-mini-rail"/);
  assert.match(home, /href=\{`\/markets\/\$\{market\.slug\}`\}/);
  assert.doesNotMatch(home, /Digital catalogue categories|home-categories|category-marquee/);
  assert.match(home, /getCategoriesWithCounts/);
  assert.match(header, /href: "\/markets"/);
  assert.match(footer, /href="\/markets"/);
  assert.match(sitemap, /MARKETS\.map\(\(market\) => market\.slug\)/);
  assert.match(sitemap, /getPublicProductSlugs/);
  assert.match(sitemap, /buildPublicSitemap/);
  assert.match(home, /getMarketplaceHomeSections/);
  assert.match(home, /RecentlyViewedShelf/);
});

test("market pages keep empty inventory honest and do not query or mutate the database", () => {
  const detailPage = readSource("src/app/markets/[slug]/page.tsx");
  const directoryPage = readSource("src/app/markets/page.tsx");
  const marketData = readSource("src/lib/markets.ts");

  assert.match(detailPage, /data-testid="market-empty-state"/);
  assert.match(detailPage, /filtersDisabled/);
  assert.match(detailPage, /<fieldset disabled/);
  assert.match(detailPage, /notFound\(\)/);
  assert.doesNotMatch(detailPage, /@\/lib\/db|\/api\/(?:seller|checkout|cart)/);
  assert.doesNotMatch(directoryPage, /@\/lib\/db/);
  assert.doesNotMatch(marketData, /priceCents|stock\s*:/);
  assert.match(detailPage, /market-digital-catalog-link/);
  assert.match(detailPage, /href="\/seller"/);
});
