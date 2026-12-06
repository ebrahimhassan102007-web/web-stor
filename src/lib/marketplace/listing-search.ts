import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { marketplaceListings, sellerProfiles } from "../db/schema";
import {
  ADVERTISER_ROLES,
  getMarketplace,
  isGovernorateKey,
  isValidSubcategory,
  type AdvertiserRole,
  type AttributeField,
  type MarketplaceSlug,
} from "../marketplaces";
import { MAX_LISTING_PRICE_EGP } from "./listing-validation";

/**
 * Pure, fail-safe URL search/filter parser + Drizzle predicate builder.
 *
 * Garbage query strings never throw and never broaden a filter accidentally:
 * unknown enum values are dropped, numbers are clamped to safe bounds, and
 * `LIKE` wildcards in user text are escaped.
 */

export const LISTING_SORTS = ["newest", "price-asc", "price-desc"] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];
export const LISTINGS_PAGE_SIZE = 12;

export type ScalarParam = string | string[] | undefined;
export type RawSearchParams = Record<string, ScalarParam>;

export type ParsedListingSearch = {
  hub: MarketplaceSlug;
  q: string;
  category: string;
  governorate: string;
  city: string;
  minPrice: number | null;
  maxPrice: number | null;
  role: AdvertiserRole | null;
  sort: ListingSort;
  page: number;
  attrEq: Record<string, string>;
  attrMin: Record<string, number>;
  attrMax: Record<string, number>;
  attrBool: Record<string, boolean>;
  attrText: Record<string, string>;
};

function first(value: ScalarParam): string {
  if (Array.isArray(value)) return (value[0] ?? "").trim();
  return (value ?? "").trim();
}

function boundedInt(raw: string, min: number, max: number): number | null {
  if (!/^\d{1,15}$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}

/** Escape `\`, `%` and `_` so user input is matched literally under `ESCAPE '\'`. */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function parseListingSearch(
  hub: MarketplaceSlug,
  params: RawSearchParams,
): ParsedListingSearch {
  const market = getMarketplace(hub);
  if (!market) throw new Error(`Unknown hub: ${hub}`);

  const q = first(params.q).slice(0, 120);
  const rawCategory = first(params.category);
  const category = isValidSubcategory(hub, rawCategory) ? rawCategory : "";
  const rawGov = first(params.governorate);
  const governorate = isGovernorateKey(rawGov, market.allowNationwideLocation) ? rawGov : "";
  const city = first(params.city).slice(0, 96);
  const rawMinPrice = boundedInt(first(params.minPrice), 1, MAX_LISTING_PRICE_EGP);
  const rawMaxPrice = boundedInt(first(params.maxPrice), 1, MAX_LISTING_PRICE_EGP);
  const minPrice =
    rawMinPrice !== null && rawMaxPrice !== null && rawMinPrice > rawMaxPrice
      ? rawMaxPrice
      : rawMinPrice;
  const maxPrice =
    rawMinPrice !== null && rawMaxPrice !== null && rawMinPrice > rawMaxPrice
      ? rawMinPrice
      : rawMaxPrice;

  const rawRole = first(params.role);
  const role = (ADVERTISER_ROLES as readonly string[]).includes(rawRole)
    ? (rawRole as AdvertiserRole)
    : null;
  const rawSort = first(params.sort);
  const sort: ListingSort = (LISTING_SORTS as readonly string[]).includes(rawSort)
    ? (rawSort as ListingSort)
    : "newest";
  const page = boundedInt(first(params.page), 1, 1000) ?? 1;

  const attrEq: Record<string, string> = {};
  const attrMin: Record<string, number> = {};
  const attrMax: Record<string, number> = {};
  const attrBool: Record<string, boolean> = {};
  const attrText: Record<string, string> = {};

  for (const field of market.attributes) {
    if (field.type === "select") {
      const raw = first(params[field.key]);
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      if (raw && allowed.has(raw)) attrEq[field.key] = raw;
    } else if (field.type === "boolean") {
      const raw = first(params[field.key]);
      if (raw === "true" || raw === "1") attrBool[field.key] = true;
      else if (raw === "false" || raw === "0") attrBool[field.key] = false;
    } else if (field.type === "int") {
      const upper = field.max ?? 10_000_000;
      const lo = boundedInt(first(params[`min_${field.key}`]), field.min ?? 0, upper);
      const hi = boundedInt(first(params[`max_${field.key}`]), field.min ?? 0, upper);
      if (lo !== null) attrMin[field.key] = lo;
      if (hi !== null) attrMax[field.key] = hi;
      if (field.filter === "select") {
        const exact = boundedInt(first(params[field.key]), field.min ?? 0, upper);
        if (exact !== null) {
          attrMin[field.key] = exact;
          attrMax[field.key] = exact;
        }
      }
    } else if (field.type === "text") {
      const raw = first(params[field.key]).slice(0, field.maxLength ?? 80);
      if (raw) attrText[field.key] = raw;
    }
  }

  return {
    hub,
    q,
    category,
    governorate,
    city,
    minPrice,
    maxPrice,
    role,
    sort,
    page,
    attrEq,
    attrMin,
    attrMax,
    attrBool,
    attrText,
  };
}

export function hasActiveFilters(search: ParsedListingSearch): boolean {
  return Boolean(
    search.q ||
      search.category ||
      search.governorate ||
      search.city ||
      search.minPrice !== null ||
      search.maxPrice !== null ||
      search.role ||
      Object.keys(search.attrEq).length > 0 ||
      Object.keys(search.attrMin).length > 0 ||
      Object.keys(search.attrMax).length > 0 ||
      Object.keys(search.attrBool).length > 0 ||
      Object.keys(search.attrText).length > 0,
  );
}

/** Public visibility invariant: published + current approved revision + approved seller. */
export function publicVisibilityPredicate(): SQL {
  return sql`${marketplaceListings.status} = 'published'
    AND ${marketplaceListings.approvedRevision} = ${marketplaceListings.revision}
    AND ${sellerProfiles.status} = 'approved'`;
}

export type FacetDimension = "category" | "governorate" | `attr:${string}` | "none";

/**
 * Build predicates for public search. When `excludeDimension` is set (facet
 * counting), that single dimension is omitted so users see how many results
 * each option would yield under their other active filters.
 */
export function buildSearchPredicates(
  search: ParsedListingSearch,
  excludeDimension: FacetDimension = "none",
): SQL[] {
  const conditions: SQL[] = [
    eq(marketplaceListings.marketplaceSlug, search.hub),
    publicVisibilityPredicate(),
  ];

  if (search.q) {
    const pattern = `%${escapeLikePattern(search.q)}%`;
    conditions.push(
      or(
        sql`${marketplaceListings.title} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${marketplaceListings.description} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${marketplaceListings.city} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${marketplaceListings.area} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${marketplaceListings.attributes}::text ILIKE ${pattern} ESCAPE '\\'`,
        sql`${sellerProfiles.storeName} ILIKE ${pattern} ESCAPE '\\'`,
      ) ?? sql`true`,
    );
  }
  if (search.category && excludeDimension !== "category") {
    conditions.push(eq(marketplaceListings.category, search.category));
  }
  if (search.governorate && excludeDimension !== "governorate") {
    conditions.push(
      inArray(marketplaceListings.governorate, [search.governorate, "all"]),
    );
  }
  if (search.city) {
    const pattern = `%${escapeLikePattern(search.city)}%`;
    conditions.push(
      or(
        sql`${marketplaceListings.city} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${marketplaceListings.area} ILIKE ${pattern} ESCAPE '\\'`,
      ) ?? sql`true`,
    );
  }
  if (search.minPrice !== null || search.maxPrice !== null) {
    conditions.push(gte(marketplaceListings.priceEgp, 1));
    if (search.minPrice !== null) conditions.push(gte(marketplaceListings.priceEgp, search.minPrice));
    if (search.maxPrice !== null) conditions.push(lte(marketplaceListings.priceEgp, search.maxPrice));
  }
  if (search.role) conditions.push(eq(marketplaceListings.advertiserRole, search.role));

  for (const [key, value] of Object.entries(search.attrEq)) {
    if (excludeDimension === `attr:${key}`) continue;
    conditions.push(sql`${marketplaceListings.attributes}->>${key} = ${value}`);
  }
  for (const [key, value] of Object.entries(search.attrBool)) {
    if (excludeDimension === `attr:${key}`) continue;
    conditions.push(sql`(${marketplaceListings.attributes}->>${key})::boolean = ${value}`);
  }
  for (const [key, value] of Object.entries(search.attrText)) {
    const pattern = `%${escapeLikePattern(value)}%`;
    conditions.push(sql`${marketplaceListings.attributes}->>${key} ILIKE ${pattern} ESCAPE '\\'`);
  }
  for (const [key, value] of Object.entries(search.attrMin)) {
    if (excludeDimension === `attr:${key}`) continue;
    // Services: a price range overlaps when upper bound (if any) >= requested min.
    if (search.hub === "services" && key === "priceMaxEgp") {
      conditions.push(
        sql`coalesce((${marketplaceListings.attributes}->>'priceMaxEgp')::numeric, ${marketplaceListings.priceEgp}) >= ${value}`,
      );
    } else {
      conditions.push(sql`(${marketplaceListings.attributes}->>${key})::numeric >= ${value}`);
    }
  }
  for (const [key, value] of Object.entries(search.attrMax)) {
    if (excludeDimension === `attr:${key}`) continue;
    if (search.hub === "services" && key === "priceMaxEgp") {
      conditions.push(sql`${marketplaceListings.priceEgp} <= ${value}`);
    } else {
      conditions.push(sql`(${marketplaceListings.attributes}->>${key})::numeric <= ${value}`);
    }
  }

  return conditions;
}

export function listingOrderBy(sort: ListingSort): SQL[] {
  if (sort === "price-asc") {
    return [
      sql`(${marketplaceListings.priceEgp} > 0) DESC`,
      asc(marketplaceListings.priceEgp),
      desc(marketplaceListings.publishedAt),
    ];
  }
  if (sort === "price-desc") {
    return [
      sql`(${marketplaceListings.priceEgp} > 0) DESC`,
      desc(marketplaceListings.priceEgp),
      desc(marketplaceListings.publishedAt),
    ];
  }
  return [
    sql`${marketplaceListings.publishedAt} DESC NULLS LAST`,
    desc(marketplaceListings.createdAt),
    desc(marketplaceListings.id),
  ];
}

export function andAll(conditions: SQL[]): SQL {
  return and(...conditions) ?? sql`true`;
}

/** Serialize active filters back into query-string entries (preserves state across pagination/sort). */
export function searchToQueryEntries(search: ParsedListingSearch): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  if (search.q) entries.push(["q", search.q]);
  if (search.category) entries.push(["category", search.category]);
  if (search.governorate) entries.push(["governorate", search.governorate]);
  if (search.city) entries.push(["city", search.city]);
  if (search.minPrice !== null) entries.push(["minPrice", String(search.minPrice)]);
  if (search.maxPrice !== null) entries.push(["maxPrice", String(search.maxPrice)]);
  if (search.role) entries.push(["role", search.role]);
  if (search.sort !== "newest") entries.push(["sort", search.sort]);
  if (search.page > 1) entries.push(["page", String(search.page)]);
  for (const [k, v] of Object.entries(search.attrEq)) entries.push([k, v]);
  for (const [k, v] of Object.entries(search.attrBool)) entries.push([k, String(v)]);
  for (const [k, v] of Object.entries(search.attrText)) entries.push([k, v]);
  const market = getMarketplace(search.hub);
  for (const [k, v] of Object.entries(search.attrMin)) {
    const field = market?.attributes.find((f: AttributeField) => f.key === k);
    if (field?.filter === "select" && search.attrMax[k] === v) entries.push([k, String(v)]);
    else entries.push([`min_${k}`, String(v)]);
  }
  for (const [k, v] of Object.entries(search.attrMax)) {
    const field = market?.attributes.find((f: AttributeField) => f.key === k);
    if (field?.filter === "select" && search.attrMin[k] === v) continue;
    entries.push([`max_${k}`, String(v)]);
  }
  return entries;
}

/** Facet select fields: show up to the first 4 select filters in the sidebar + all in "more filters". */
export function filterableSelectFields(hub: MarketplaceSlug): AttributeField[] {
  const market = getMarketplace(hub);
  return (market?.attributes ?? []).filter((f) => f.filter === "select" && f.type === "select");
}

export function notEqualId(id: string): SQL {
  return ne(marketplaceListings.id, id);
}
