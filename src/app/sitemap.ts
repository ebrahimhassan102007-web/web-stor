import type { MetadataRoute } from "next";
import { getPublicProductSlugs } from "@/lib/catalog";
import { MARKETS } from "@/lib/markets";
import {
  buildPublicSitemap,
  MAX_SITEMAP_URLS,
  PUBLIC_SITEMAP_PATHS,
} from "@/lib/seo";

// Product/catalog data can change between requests; do not cache stale URLs.
export const dynamic = "force-dynamic";

/** Public storefront URLs only — no accounts, admin, checkout, or noindex pages. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const marketSlugs = MARKETS.map((market) => market.slug);
  const productLimit = Math.max(
    0,
    MAX_SITEMAP_URLS - PUBLIC_SITEMAP_PATHS.length - marketSlugs.length,
  );
  const productSlugs = await getPublicProductSlugs(productLimit);

  return buildPublicSitemap({ productSlugs, marketSlugs });
}
