import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller, requireSellerUser } from "@/lib/marketplace/seller-http";
import { validateListingInput } from "@/lib/marketplace/listing-validation";
import {
  createMarketplaceListing,
  isMarketplaceStorageReady,
  listSellerMarketplaceListings,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);
  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonOk({ storageReady: false, listings: [] });
    }
    const rows = await listSellerMarketplaceListings(db, auth.context.seller.id);
    return jsonOk({
      storageReady: true,
      listings: rows.map((r) => ({
        id: r.listing.id,
        marketplaceSlug: r.listing.marketplaceSlug,
        category: r.listing.category,
        title: r.listing.title,
        priceType: r.listing.priceType,
        priceEgp: r.listing.priceEgp,
        pricePeriod: r.listing.pricePeriod,
        governorate: r.listing.governorate,
        city: r.listing.city,
        area: r.listing.area,
        advertiserRole: r.listing.advertiserRole,
        contactMethod: r.listing.contactMethod,
        status: r.listing.status,
        moderationReason: r.listing.moderationReason,
        revision: r.listing.revision,
        approvedRevision: r.listing.approvedRevision,
        imageCount: Number(r.imageCount ?? 0),
        coverImageId: r.coverImageId,
        newInquiries: Number(r.newInquiries ?? 0),
        publishedAt: r.listing.publishedAt?.toISOString() ?? null,
        updatedAt: r.listing.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonOk({ storageReady: false, listings: [] });
    }
    return handleUnexpected("seller-listings-list", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireLiveSeller();
  if ("response" in auth) return auth.response;
  const { user, seller } = { user: auth.context.user, seller: auth.seller };

  const body = await readJsonBody(request, 64 * 1024);
  if (!body.ok) {
    await noteRejectedBody(request, body);
    return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
  }
  const validated = validateListingInput(body.value);
  if (!validated.ok) {
    return jsonError(validated.code, 400, { fields: validated.fields });
  }

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-listing-create", user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 40,
        emailLimit: 25,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const created = await createMarketplaceListing(db, {
      sellerId: seller.id,
      actorId: user.id,
      data: validated.data,
    });
    if (!created.ok) {
      return jsonError(
        created.error,
        created.error === "SELLER_NOT_APPROVED" ? 403 : 400,
      );
    }

    await recordSecurityEvent("marketplace_listing_created", user.id, created.listing.id);
    return jsonOk(
      {
        listing: {
          id: created.listing.id,
          marketplaceSlug: created.listing.marketplaceSlug,
          status: created.listing.status,
          revision: created.listing.revision,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listings-create", error);
  }
}
