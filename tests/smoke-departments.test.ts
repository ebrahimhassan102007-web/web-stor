import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../src/lib/db/schema";
import { seedMissingCatalog } from "../src/lib/db/seed-catalog";
import { SEED_CATEGORIES } from "../src/lib/db/seed-data";
import {
  auditDepartmentLinks,
  extractDepartmentLinks,
  isDepartmentSlug,
} from "../scripts/smoke-departments";

const seedSlugs = SEED_CATEGORIES.map((category) => category.slug);

function homeWithDepartments(slugs: readonly string[]): string {
  const pills = slugs
    .map((slug) => `<a href="/products?category=${slug}">${slug}</a>`)
    .join("");
  return `<html><body><nav>${pills}</nav></body></html>`;
}

test("official SEED_CATEGORIES links pass instead of being flagged as dead", () => {
  const home = homeWithDepartments(seedSlugs);
  const audit = auditDepartmentLinks({
    homeHtml: home,
    sweptHtmls: [home, '<a href="/products?category=gift-cards">footer</a>'],
    liveSlugs: seedSlugs,
  });

  assert.equal(audit.ok, true);
  assert.deepEqual(audit.deadLinks, []);
  assert.deepEqual(audit.invalidLinks, []);
  assert.deepEqual(audit.unlinkedLive, []);
  assert.deepEqual(audit.homeLinks, [...seedSlugs].sort());
});

test("department count is not hardcoded to six (1, 4 and 12 all pass when fully linked)", () => {
  for (const slugs of [
    ["only-dept"],
    seedSlugs,
    Array.from({ length: 12 }, (_, index) => `dept-${index + 1}`),
  ]) {
    const home = homeWithDepartments(slugs);
    const audit = auditDepartmentLinks({ homeHtml: home, sweptHtmls: [home], liveSlugs: slugs });
    assert.equal(audit.ok, true, `expected ${slugs.length} live departments to pass`);
  }
});

test("a dead department link anywhere in swept pages (footer, drawer, EN/AR) fails", () => {
  const home = homeWithDepartments(seedSlugs);
  const footerWithDeadLink = '<footer><a href="/products?category=phantom-dept">Phantom</a></footer>';
  const audit = auditDepartmentLinks({
    homeHtml: home,
    sweptHtmls: [home, footerWithDeadLink],
    liveSlugs: seedSlugs,
  });

  assert.equal(audit.ok, false);
  assert.deepEqual(audit.deadLinks, ["phantom-dept"]);
});

test("a live department missing from the homepage links fails", () => {
  const partialHome = homeWithDepartments(seedSlugs.slice(0, 3));
  const audit = auditDepartmentLinks({
    homeHtml: partialHome,
    sweptHtmls: [partialHome],
    liveSlugs: seedSlugs,
  });

  assert.equal(audit.ok, false);
  assert.deepEqual(audit.unlinkedLive, [seedSlugs[3]]);
});

test("extracts slugs with digits, escaped ampersands, any query order and fragments", () => {
  const html = [
    '<a href="/products?category=ea-fc-24">digits</a>',
    '<a href="/products?sort=popular&amp;category=gift-cards&amp;page=2">escaped</a>',
    '<a href="/products?category=game-topups#grid">fragment</a>',
    '<a href="/products?category=gift-cards&sort=newest">raw ampersand</a>',
    '<a href="/products/pubg-660-uc">product detail — not a category link</a>',
    '<a href="/products?sort=newest">sort only</a>',
  ].join("\n");

  assert.deepEqual(
    [...extractDepartmentLinks(html)].sort(),
    ["ea-fc-24", "game-topups", "gift-cards"],
  );
});

test("malformed or unsafe category targets fail as invalid links", () => {
  const home = homeWithDepartments(seedSlugs);
  const hostile = [
    '<a href="/products?category=../admin">traversal</a>',
    '<a href="/products?category=a%3Cb%3E">markup</a>',
    '<a href="/products?category=">empty</a>',
    '<a href="/products?category=%E0%A4%A">bad escape</a>',
    `<a href="/products?category=${"x".repeat(65)}">too long</a>`,
  ].join("\n");
  const audit = auditDepartmentLinks({
    homeHtml: home,
    sweptHtmls: [home, hostile],
    liveSlugs: seedSlugs,
  });

  assert.equal(audit.ok, false);
  assert.equal(audit.invalidLinks.length, 5);
  assert.equal(isDepartmentSlug("windows-11"), true);
  assert.equal(isDepartmentSlug("has_underscore"), false);
  assert.equal(isDepartmentSlug("has space"), false);
});

test("fails closed when no live department list is available", () => {
  const noPages = auditDepartmentLinks({
    homeHtml: "",
    sweptHtmls: [],
    liveSlugs: [],
  });
  assert.equal(noPages.ok, false);
  assert.deepEqual(noPages.liveSlugs, []);

  const home = homeWithDepartments(seedSlugs);
  const unknownLive = auditDepartmentLinks({
    homeHtml: home,
    sweptHtmls: [home],
    liveSlugs: [],
  });
  assert.equal(unknownLive.ok, false);
  assert.deepEqual(unknownLive.liveSlugs, []);
  assert.deepEqual(unknownLive.deadLinks, [...seedSlugs].sort());
});

test("PGlite: an officially seeded database yields every SEED_CATEGORIES slug in id order", async () => {
  const client = new PGlite();
  try {
    const pgliteDb = drizzlePglite(client, { schema });
    await migrate(pgliteDb, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    await seedMissingCatalog(pgliteDb as unknown as NodePgDatabase<typeof schema>);

    // The exact query `scripts/smoke-db.ts` runs for listDepartmentSlugs().
    const { rows } = await client.query<{ slug: string }>(
      "select slug from categories order by id",
    );
    const liveSlugs = rows.map((row) => row.slug).filter(isDepartmentSlug);
    assert.deepEqual(liveSlugs, seedSlugs);

    const home = homeWithDepartments(liveSlugs);
    const audit = auditDepartmentLinks({ homeHtml: home, sweptHtmls: [home], liveSlugs });
    assert.equal(audit.ok, true);
    assert.equal(audit.homeLinks.length, SEED_CATEGORIES.length);
  } finally {
    await client.close();
  }
});
