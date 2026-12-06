import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller } from "@/lib/marketplace/seller-http";
import {
  isMissingMarketplaceSchemaError,
  optimizeListingImage,
  readBoundedListingImage,
} from "@/lib/marketplace/listing-images";
import {
  addMarketplaceListingImage,
  getSellerMarketplaceListing,
  isMarketplaceStorageReady,
} from "@/lib/marketplace/listing-store";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ listingId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireLiveSeller();
  if ("response" in auth) return auth.response;
  const { user, seller } = { user: auth.context.user, seller: auth.seller };

  const { listingId } = await context.params;
  const id = z.string().uuid().safeParse(listingId);
  if (!id.success) return jsonError("LISTING_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-listing-image", user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 60,
        emailLimit: 40,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    // Check ownership BEFORE decoding an uploaded payload.
    const owned = await getSellerMarketplaceListing(db, seller.id, id.data);
    if (!owned || owned.status === "archived") return jsonError("LISTING_NOT_FOUND", 404);

    const raw = await readBoundedListingImage(request);
    if (!raw.ok) return jsonError(raw.code, raw.status);

    const optimized = await optimizeListingImage(raw.buffer);
    if (!optimized.ok) {
      return jsonError(optimized.code, optimized.code === "IMAGE_UNSUPPORTED_TYPE" ? 415 : 400);
    }

    const added = await addMarketplaceListingImage(db, {
      sellerId: seller.id,
      actorId: user.id,
      listingId: id.data,
      image: optimized,
    });
    if (!added.ok) {
      const status =
        added.error === "NOT_FOUND"
          ? 404
          : added.error === "IMAGE_LIMIT_REACHED"
            ? 409
            : 400;
      return jsonError(added.error, status);
    }

    await recordSecurityEvent("marketplace_listing_image_added", user.id, added.image.id);
    return jsonOk(
      {
        image: added.image,
        listingStatus: added.listing.status,
        revision: added.listing.revision,
        imageCount: added.imageCount,
      },
      { status: 201 },
    );
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-image-post", error);
  }
}
