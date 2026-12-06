import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { isMarketplaceSlug } from "@/lib/marketplaces";
import { parseListingSearch, type RawSearchParams } from "@/lib/marketplace/listing-search";
import {
  isMarketplaceStorageReady,
  searchPublishedMarketplaceListings,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  if (!isMarketplaceSlug(slug)) return jsonError("MARKETPLACE_NOT_FOUND", 404);

  const raw: RawSearchParams = {};
  for (const [k, v] of request.nextUrl.searchParams.entries()) {
    if (!(k in raw)) raw[k] = v;
  }
  const search = parseListingSearch(slug, raw);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonOk({
        storageReady: false,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 12,
        totalPages: 1,
        categoryFacets: [],
        governorateFacets: [],
        attributeFacets: {},
      });
    }
    const result = await searchPublishedMarketplaceListings(db, search);
    return jsonOk({
      storageReady: true,
      ...result,
      rows: result.rows.map((r) => ({
        ...r,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        seller: {
          ...r.seller,
          approvedAt: r.seller.approvedAt?.toISOString() ?? null,
        },
      })),
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonOk({
        storageReady: false,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 12,
        totalPages: 1,
        categoryFacets: [],
        governorateFacets: [],
        attributeFacets: {},
      });
    }
    return handleUnexpected("marketplace-listings-search", error);
  }
}
