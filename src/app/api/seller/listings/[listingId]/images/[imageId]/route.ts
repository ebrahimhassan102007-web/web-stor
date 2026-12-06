import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller, requireSellerUser } from "@/lib/marketplace/seller-http";
import {
  deleteMarketplaceListingImage,
  getSellerListingImage,
  isMarketplaceStorageReady,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ listingId: string; imageId: string }> };

export async function GET(_request: NextRequest, context: Context) {
  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const { imageId } = await context.params;
  const parsed = z.string().uuid().safeParse(imageId);
  if (!parsed.success) return jsonError("IMAGE_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) return jsonError("IMAGE_NOT_FOUND", 404);
    const img = await getSellerListingImage(db, auth.context.seller.id, parsed.data);
    if (!img) return jsonError("IMAGE_NOT_FOUND", 404);
    return new NextResponse(new Uint8Array(img.webp), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, no-cache, must-revalidate",
        Vary: "Cookie",
      },
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) return jsonError("IMAGE_NOT_FOUND", 404);
    return handleUnexpected("seller-listing-image-get", error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireLiveSeller();
  if ("response" in auth) return auth.response;
  const { user, seller } = { user: auth.context.user, seller: auth.seller };

  const { listingId, imageId } = await context.params;
  const lId = z.string().uuid().safeParse(listingId);
  const iId = z.string().uuid().safeParse(imageId);
  if (!lId.success || !iId.success) return jsonError("IMAGE_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-listing-image-delete", user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 60,
        emailLimit: 40,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const deleted = await deleteMarketplaceListingImage(db, {
      sellerId: seller.id,
      actorId: user.id,
      listingId: lId.data,
      imageId: iId.data,
    });
    if (!deleted.ok) return jsonError("IMAGE_NOT_FOUND", 404);

    await recordSecurityEvent("marketplace_listing_image_deleted", user.id, iId.data);
    return jsonOk({
      listingStatus: deleted.listing.status,
      revision: deleted.listing.revision,
      imageCount: deleted.imageCount,
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-image-delete", error);
  }
}
