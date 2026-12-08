import "server-only";
import { db, categories, products, orders, promoCodes } from "@/lib/db";
import type { Category, Product } from "@/lib/db/schema";
import { SEED_CATEGORIES, SEED_PRODUCTS } from "@/lib/db/seed-data";
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { productQuerySchema, slugSchema, orderNumberSchema } from "@/lib/validation";
import { PUBLIC_PRODUCT_VISIBILITY } from "@/lib/marketplace/product-visibility";

/**
 * Catalogue data access.
 *
 * If DATABASE_URL is not configured, the connected database is missing its
 * catalogue tables (Postgres 42P01), or its catalogue has not been seeded yet,
 * public pages use a read-only preview from the same source data as the
 * explicit seed script. This preview does not persist data and must never be
 * used for carts, checkout, auth, orders, or fulfilment. Other database errors
 * still surface normally.
 */

const hasDatabase = () => Boolean(process.env.DATABASE_URL?.trim());
const previewCreatedAt = new Date("2026-01-01T00:00:00.000Z");

/**
 * Postgres error 42P01 means a referenced table/view is missing.
 * Use the preview for this schema-not-ready condition only. Connectivity,
 * permission and other query failures should not be disguised as success.
 */
function isMissingDatabaseRelation(error: unknown): boolean {
  const visited = new Set<object>();
  let current: unknown = error;

  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const candidate = current as { code?: unknown; cause?: unknown };
    if (candidate.code === "42P01") return true;
    current = candidate.cause;
  }

  return false;
}

const previewCategories: Category[] = SEED_CATEGORIES.map((category, index) => ({
  ...category,
  id: index + 1,
  createdAt: previewCreatedAt,
}));

const previewCategoryIdBySlug = new Map(
  previewCategories.map((category) => [category.slug, category.id]),
);

const previewProducts: Product[] = SEED_PRODUCTS.map((product, index) => ({
  ...product,
  id: index + 1,
  categoryId: previewCategoryIdBySlug.get(product.category) ?? 1,
  // Preview stock is intentionally zero: seed quantities are not live inventory.
  stock: 0,
  rating: "0.0",
  reviewCount: 0,
  featured: product.featured ?? false,
  // S-26: platform-owned preview catalogue, never a live seller listing.
  sellerId: null,
  isActive: true,
  createdAt: previewCreatedAt,
}));

function findPreviewCategory(slug: string) {
  return previewCategories.find((category) => category.slug === slug);
}

function getPreviewCategoriesWithCounts() {
  return previewCategories.map((category) => ({
    id: category.id,
    slug: category.slug,
    name: category.name,
    nameAr: category.nameAr,
    description: category.description,
    descriptionAr: category.descriptionAr,
    icon: category.icon,
    productCount: previewProducts.filter((product) => product.categoryId === category.id).length,
  }));
}

const PREVIEW_ONLY_PRODUCT_SLUGS = new Set([
  "gemini-pro-1mo",
  "chatgpt-pro-1mo",
  "free-fire-110-diamonds",
  "free-fire-530-diamonds",
  "claude-pro-1mo",
  "pubg-325-uc",
  "pubg-660-uc",
]);

/**
 * Keep showcase listings visible on Vercel Preview even when Preview is
 * connected to an already-seeded database. These rows are synthetic,
 * read-only and never inserted into the database or accepted by checkout.
 */
async function getPreviewOnlyRows(existingSlugs: string[] = []) {
  const existing = new Set(existingSlugs);
  const missingSlugs = Array.from(PREVIEW_ONLY_PRODUCT_SLUGS).filter(
    (slug) => !existing.has(slug),
  );
  if (missingSlugs.length === 0) return [];

  // Never resurrect an unpublished or non-approved real listing as a synthetic showcase item.
  const existingRows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(inArray(products.slug, missingSlugs));
  for (const row of existingRows) existing.add(row.slug);

  const remainingSlugs = missingSlugs.filter((slug) => !existing.has(slug));
  if (remainingSlugs.length === 0) return [];

  const categoriesInDb = await db.select().from(categories);
  return previewProducts
    .filter((product) => PREVIEW_ONLY_PRODUCT_SLUGS.has(product.slug) && !existing.has(product.slug))
    .flatMap((product) => {
      const seed = SEED_PRODUCTS.find((item) => item.slug === product.slug);
      const category = categoriesInDb.find((item) => item.slug === seed?.category);
      if (!category) return [];
      const previewProduct = {
        ...product,
        id: 1_000_000 + product.id,
        categoryId: category.id,
        stock: 0,
        rating: "0.0",
        reviewCount: 0,
      };
      return [{
        product: previewProduct,
        categoryName: category.name,
        categoryNameAr: category.nameAr,
        categorySlug: category.slug,
      }];
    });
}

export type CatalogSort = "newest" | "price-asc" | "price-desc" | "rating" | "popular";
export type CatalogViewMode = "grid" | "list";

export type AppliedProductFilters = {
  q: string;
  category: string;
  sort: CatalogSort;
  minPrice: string;
  maxPrice: string;
  minRating: number;
  inStock: boolean;
  featured: boolean;
  deals: boolean;
  delivery: string;
  view: CatalogViewMode;
};

function parseExtraFacets(rawFilters: ProductFilters, base: { q: string; category: string; sort: "newest" | "price-asc" | "price-desc" | "rating" }): AppliedProductFilters {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const rawSort = first(rawFilters.sort);
  const sort: CatalogSort =
    rawSort === "popular" ? "popular" : base.sort;

  const parseUsdBound = (raw: string | undefined): string => {
    if (!raw) return "";
    const trimmed = raw.trim();
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(trimmed)) return "";
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || num > 10_000) return "";
    return trimmed;
  };

  const minPrice = parseUsdBound(first(rawFilters.minPrice));
  const maxPrice = parseUsdBound(first(rawFilters.maxPrice));

  const rawMinRating = Number(first(rawFilters.minRating) ?? "0");
  const minRating = Number.isInteger(rawMinRating) && rawMinRating >= 1 && rawMinRating <= 5 ? rawMinRating : 0;

  const inStock = first(rawFilters.inStock) === "1";
  const featured = first(rawFilters.featured) === "1";
  const deals = first(rawFilters.deals) === "1";

  const rawDelivery = first(rawFilters.delivery) ?? "";
  const delivery = ["none", "player-id", "region", "activation-email"].includes(rawDelivery)
    ? rawDelivery
    : "";

  const view: CatalogViewMode = first(rawFilters.view) === "list" ? "list" : "grid";

  return {
    q: base.q,
    category: base.category,
    sort,
    minPrice,
    maxPrice,
    minRating,
    inStock,
    featured,
    deals,
    delivery,
    view,
  };
}

function matchesProductFacets(product: Product, applied: AppliedProductFilters): boolean {
  if (applied.minPrice) {
    const minCents = Math.round(Number(applied.minPrice) * 100);
    if (product.priceCents < minCents) return false;
  }
  if (applied.maxPrice) {
    const maxCents = Math.round(Number(applied.maxPrice) * 100);
    if (product.priceCents > maxCents) return false;
  }
  if (applied.minRating > 0 && Number(product.rating) < applied.minRating) {
    return false;
  }
  if (applied.inStock && product.stock <= 0) {
    return false;
  }
  if (applied.featured && !product.featured) {
    return false;
  }
  if (applied.deals && !(product.featured || product.priceCents <= 1500)) {
    return false;
  }
  if (applied.delivery && product.inputType !== applied.delivery) {
    return false;
  }
  return true;
}

function getPreviewFilteredProducts(applied: AppliedProductFilters) {
  const { q, category, sort } = applied;
  const rows = filterPreviewProducts(q, category)
    .filter((product) => matchesProductFacets(product, applied))
    .sort((a, b) => {
      if (sort === "price-asc") return a.priceCents - b.priceCents;
      if (sort === "price-desc") return b.priceCents - a.priceCents;
      if (sort === "popular") {
        return (
          b.reviewCount - a.reviewCount ||
          Number(b.rating) - Number(a.rating) ||
          Number(b.featured) - Number(a.featured)
        );
      }
      if (sort === "rating") {
        return (
          Number(b.rating) - Number(a.rating) ||
          Number(b.featured) - Number(a.featured) ||
          b.id - a.id
        );
      }
      return b.id - a.id;
    })
    .slice(0, 60)
    .map((product) => {
      const productCategory = previewCategories.find((item) => item.id === product.categoryId);
      return {
        product,
        categoryName: productCategory?.name ?? "",
        categoryNameAr: productCategory?.nameAr ?? "",
        categorySlug: productCategory?.slug ?? "",
      };
    });

  return { rows, applied };
}

function getPreviewProductBySlug(slug: string) {
  const product = previewProducts.find((item) => item.slug === slug);
  if (!product) return null;
  const category = previewCategories.find((item) => item.id === product.categoryId);
  if (!category) return null;
  return {
    product,
    categoryName: category.name,
    categoryNameAr: category.nameAr,
    categorySlug: category.slug,
  };
}

function filterPreviewProducts(q: string, category: string) {
  const normalizedQuery = q.toLocaleLowerCase();
  return previewProducts.filter((product) => {
    const matchesCategory =
      !category || findPreviewCategory(category)?.id === product.categoryId;
    const searchText = [
      product.name,
      product.nameAr,
      product.description,
      product.descriptionAr,
    ].join(" ").toLocaleLowerCase();
    return matchesCategory && (!normalizedQuery || searchText.includes(normalizedQuery));
  });
}

async function hasDatabaseProducts() {
  const [product] = await db
    .select({ id: products.id })
    .from(products)
    .limit(1);
  return Boolean(product);
}

export async function getCategories() {
  if (!hasDatabase()) return previewCategories;
  try {
    const rows = await db.select().from(categories).orderBy(asc(categories.id));
    return rows.length ? rows : previewCategories;
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return previewCategories;
    throw error;
  }
}

/**
 * Public slugs for the sitemap only. This reads genuinely visible database
 * rows; synthetic preview catalogue entries are intentionally not indexed.
 */
export async function getPublicProductSlugs(limit = 50_000): Promise<string[]> {
  if (!Number.isInteger(limit) || limit <= 0 || !hasDatabase()) return [];
  const safeLimit = Math.min(limit, 50_000);

  try {
    const rows = await db
      .select({ slug: products.slug })
      .from(products)
      .where(PUBLIC_PRODUCT_VISIBILITY)
      .orderBy(asc(products.slug))
      .limit(safeLimit);
    return rows.map((row) => row.slug);
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return [];
    throw error;
  }
}

export async function getCategoriesWithCounts() {
  if (!hasDatabase()) return getPreviewCategoriesWithCounts();

  try {
    const rows = await db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        nameAr: categories.nameAr,
        description: categories.description,
        descriptionAr: categories.descriptionAr,
        icon: categories.icon,
        productCount: sql<number>`count(${products.id})::int`,
      })
      .from(categories)
      .leftJoin(
        products,
        and(eq(products.categoryId, categories.id), PUBLIC_PRODUCT_VISIBILITY),
      )
      .groupBy(categories.id)
      .orderBy(asc(categories.id));
    return rows.length ? rows : getPreviewCategoriesWithCounts();
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return getPreviewCategoriesWithCounts();
    throw error;
  }
}

export async function getFeaturedProducts(limit = 8) {
  const preview = () => previewProducts.filter((product) => product.featured).slice(0, limit);
  if (!hasDatabase()) return preview();

  try {
    const existing = await db
      .select()
      .from(products)
      .where(and(eq(products.featured, true), PUBLIC_PRODUCT_VISIBILITY))
      .orderBy(desc(products.rating))
      .limit(limit);
    if (existing.length === 0 && !(await hasDatabaseProducts())) return preview();

    const showcase = await getPreviewOnlyRows(existing.map((product) => product.slug));
    return [...showcase.filter((row) => row.product.featured).map((row) => row.product), ...existing].slice(0, limit);
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return preview();
    throw error;
  }
}

export type ProductFilters = {
  q?: string | string[];
  category?: string | string[];
  sort?: string | string[];
  minPrice?: string | string[];
  maxPrice?: string | string[];
  minRating?: string | string[];
  inStock?: string | string[];
  featured?: string | string[];
  deals?: string | string[];
  delivery?: string | string[];
  view?: string | string[];
};

export async function getFilteredProducts(rawFilters: ProductFilters) {
  const first = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v;

  const rawSort = first(rawFilters.sort);
  const normalizedBaseSort = rawSort === "popular" ? "rating" : rawSort;

  const parsed = productQuerySchema.safeParse({
    q: first(rawFilters.q),
    category: first(rawFilters.category),
    sort: normalizedBaseSort,
  });
  // Invalid query params fall back to safe defaults instead of erroring.
  const base = parsed.success
    ? parsed.data
    : { q: "", category: "", sort: "newest" as const };

  const applied = parseExtraFacets(rawFilters, base);
  const { q, category, sort } = applied;

  if (!hasDatabase()) return getPreviewFilteredProducts(applied);

  try {
  // Published **and** owned by the platform or an approved seller.
  const conditions = [PUBLIC_PRODUCT_VISIBILITY];
  if (q) {
    // ilike is parameterized; escape LIKE wildcards in user input.
    const escaped = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    conditions.push(
      or(
        ilike(products.name, `%${escaped}%`),
        ilike(products.description, `%${escaped}%`),
        // Arabic copy is searchable too (e.g. "شدات" or "بطاقة").
        ilike(products.nameAr, `%${escaped}%`),
        ilike(products.descriptionAr, `%${escaped}%`),
      )!,
    );
  }
  if (category) {
    conditions.push(eq(categories.slug, category));
  }
  if (applied.minPrice) {
    conditions.push(gte(products.priceCents, Math.round(Number(applied.minPrice) * 100)));
  }
  if (applied.maxPrice) {
    conditions.push(lte(products.priceCents, Math.round(Number(applied.maxPrice) * 100)));
  }
  if (applied.inStock) {
    conditions.push(gt(products.stock, 0));
  }
  if (applied.featured) {
    conditions.push(eq(products.featured, true));
  }
  if (applied.deals) {
    conditions.push(or(eq(products.featured, true), lte(products.priceCents, 1500))!);
  }
  if (applied.delivery) {
    conditions.push(eq(products.inputType, applied.delivery));
  }

  const orderBy = {
    newest: [desc(products.createdAt), desc(products.id)],
    "price-asc": [asc(products.priceCents)],
    "price-desc": [desc(products.priceCents)],
    rating: [desc(products.rating), desc(products.featured), desc(products.createdAt)],
    popular: [desc(products.reviewCount), desc(products.rating), desc(products.featured)],
  }[sort];

  const rows = await db
    .select({
      product: products,
      categoryName: categories.name,
      categoryNameAr: categories.nameAr,
      categorySlug: categories.slug,
    })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(...orderBy)
    .limit(60);

  if (rows.length === 0 && !(await hasDatabaseProducts())) {
    return getPreviewFilteredProducts(applied);
  }

  const filteredDbRows = rows.filter((row) => matchesProductFacets(row.product, applied));
  const showcase = await getPreviewOnlyRows(rows.map((row) => row.product.slug));
  const matchingShowcase = showcase.filter((row) => {
    const matchesCategory = !category || row.categorySlug === category;
    const searchText = [row.product.name, row.product.nameAr, row.product.description, row.product.descriptionAr].join(" ").toLocaleLowerCase();
    return (
      matchesCategory &&
      (!q || searchText.includes(q.toLocaleLowerCase())) &&
      matchesProductFacets(row.product, applied)
    );
  });
  return { rows: [...filteredDbRows, ...matchingShowcase].slice(0, 60), applied };
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return getPreviewFilteredProducts(applied);
    throw error;
  }
}

/**
 * Compact, public search index for the header omnibox (Wave 6).
 *
 * One small payload — products (name in both languages, price, category) and
 * categories (name, icon, count). Everything the omnibox shows is public
 * storefront data: no seller identity, no stock secrets, no pricing rules.
 * The client filters this list locally, so typing never hits the network.
 */
export type OmniboxIndex = {
  products: {
    slug: string;
    name: string;
    nameAr: string;
    icon: string;
    priceCents: number;
    categoryName: string;
    categoryNameAr: string;
    categorySlug: string;
    inputType: string;
  }[];
  categories: {
    slug: string;
    name: string;
    nameAr: string;
    icon: string;
    productCount: number;
  }[];
};

export async function getOmniboxIndex(): Promise<OmniboxIndex> {
  const [categoriesWithCounts, { rows }] = await Promise.all([
    getCategoriesWithCounts(),
    getFilteredProducts({ sort: "newest" }),
  ]);

  return {
    products: rows.slice(0, 60).map(({ product, categoryName, categoryNameAr, categorySlug }) => ({
      slug: product.slug,
      name: product.name,
      nameAr: product.nameAr,
      icon: product.icon,
      priceCents: product.priceCents,
      categoryName,
      categoryNameAr,
      categorySlug,
      inputType: product.inputType,
    })),
    categories: categoriesWithCounts.map((category) => ({
      slug: category.slug,
      name: category.name,
      nameAr: category.nameAr,
      icon: category.icon,
      productCount: category.productCount,
    })),
  };
}

export async function getProductBySlug(rawSlug: string) {
  const parsed = slugSchema.safeParse(rawSlug);
  if (!parsed.success) return null;

  if (!hasDatabase()) return getPreviewProductBySlug(parsed.data);

  try {
    const [row] = await db
      .select({
        product: products,
        categoryName: categories.name,
        categoryNameAr: categories.nameAr,
        categorySlug: categories.slug,
      })
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .where(and(eq(products.slug, parsed.data), PUBLIC_PRODUCT_VISIBILITY))
      .limit(1);

    if (row) return row;
    const showcase = await getPreviewOnlyRows();
    const showcaseProduct = showcase.find((item) => item.product.slug === parsed.data);
    if (showcaseProduct) return showcaseProduct;
    return (await hasDatabaseProducts()) ? null : getPreviewProductBySlug(parsed.data);
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return getPreviewProductBySlug(parsed.data);
    throw error;
  }
}

export async function getRelatedProducts(categoryId: number, excludeId: number, limit = 4) {
  const preview = () => previewProducts
    .filter((product) => product.categoryId === categoryId && product.id !== excludeId)
    .slice(0, limit);
  if (!hasDatabase()) return preview();

  try {
    const rows = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.categoryId, categoryId),
          sql`${products.id} <> ${excludeId}`,
          PUBLIC_PRODUCT_VISIBILITY,
        ),
      )
      .orderBy(desc(products.rating))
      .limit(limit);
    if (rows.length > 0 || (await hasDatabaseProducts())) return rows;
    return preview();
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return preview();
    throw error;
  }
}

export async function orderExistsByNumber(rawNumber: string): Promise<boolean> {
  const parsed = orderNumberSchema.safeParse(rawNumber);
  if (!parsed.success || !hasDatabase()) return false;

  try {
    const [order] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.orderNumber, parsed.data))
      .limit(1);
    return Boolean(order);
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return false;
    throw error;
  }
}

export type CatalogProductRow = {
  product: Product;
  categoryName: string;
  categoryNameAr: string;
  categorySlug: string;
};

/** Safe read of active public promo codes (falls back to [] when DB is unconfigured). */
export async function getActivePublicPromos() {
  if (!hasDatabase()) return [];
  try {
    const now = new Date();
    return await db
      .select({
        code: promoCodes.code,
        discountType: promoCodes.discountType,
        discountValue: promoCodes.discountValue,
        minSubtotalCents: promoCodes.minSubtotalCents,
        maxDiscountCents: promoCodes.maxDiscountCents,
        expiresAt: promoCodes.expiresAt,
      })
      .from(promoCodes)
      .where(
        and(
          // A promo is public only when it is active, explicitly flagged
          // public, and has started. Without the last two clauses `/offers`
          // advertised private/VIP codes and scheduled campaigns before launch.
          eq(promoCodes.isActive, true),
          eq(promoCodes.isPublic, true),
          lte(promoCodes.startsAt, now),
          or(isNull(promoCodes.expiresAt), gt(promoCodes.expiresAt, now)),
        ),
      )
      .orderBy(asc(promoCodes.code))
      .limit(20);
  } catch (error) {
    if (isMissingDatabaseRelation(error)) return [];
    throw error;
  }
}

/**
 * Real merchandising shelves for the Marketplace Homepage (`/`).
 * Never invents discounts, reviews, or sales numbers — orders and groups actual
 * catalog rows from the database (or read-only seed preview when DB is absent).
 */
export async function getMarketplaceHomeSections(): Promise<{
  deals: CatalogProductRow[];
  bestSellers: CatalogProductRow[];
  recommended: CatalogProductRow[];
  newArrivals: CatalogProductRow[];
}> {
  const { rows } = await getFilteredProducts({});

  const deals = [...rows]
    .filter((r) => r.product.featured || r.product.priceCents <= 1500)
    .sort(
      (a, b) =>
        Number(b.product.featured) - Number(a.product.featured) ||
        a.product.priceCents - b.product.priceCents,
    )
    .slice(0, 8);

  const bestSellers = [...rows]
    .sort(
      (a, b) =>
        b.product.reviewCount - a.product.reviewCount ||
        Number(b.product.rating) - Number(a.product.rating) ||
        Number(b.product.featured) - Number(a.product.featured),
    )
    .slice(0, 8);

  const newArrivals = [...rows]
    .sort(
      (a, b) =>
        new Date(b.product.createdAt).getTime() - new Date(a.product.createdAt).getTime() ||
        b.product.id - a.product.id,
    )
    .slice(0, 8);

  // Balanced cross-category recommendations: pick up to 2 per category in round-robin.
  const byCategory = new Map<string, CatalogProductRow[]>();
  for (const row of rows) {
    const list = byCategory.get(row.categorySlug) ?? [];
    list.push(row);
    byCategory.set(row.categorySlug, list);
  }
  const recommended: CatalogProductRow[] = [];
  for (let round = 0; round < 3 && recommended.length < 8; round++) {
    for (const list of byCategory.values()) {
      const candidate = list[round];
      if (candidate && !recommended.some((r) => r.product.slug === candidate.product.slug)) {
        recommended.push(candidate);
        if (recommended.length >= 8) break;
      }
    }
  }

  return { deals, bestSellers, recommended, newArrivals };
}

/** Complementary products across other categories + same category for PDP discovery. */
export async function getComplementaryProducts(
  categoryId: number,
  excludeId: number,
  limit = 3,
): Promise<CatalogProductRow[]> {
  const { rows } = await getFilteredProducts({ sort: "popular" });
  const sameCat = rows.filter(
    (r) => r.product.categoryId === categoryId && r.product.id !== excludeId,
  );
  const crossCat = rows.filter(
    (r) => r.product.categoryId !== categoryId && r.product.id !== excludeId,
  );
  return [...sameCat.slice(0, 2), ...crossCat.slice(0, 2)].slice(0, limit);
}

