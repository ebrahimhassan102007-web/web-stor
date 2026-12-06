import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest } from "@/lib/security/request-guard";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller } from "@/lib/marketplace/seller-http";
import {
  isMarketplaceStorageReady,
  submitMarketplaceListing,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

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
      !(await enforceAuthRateLimit(request, "seller-listing-submit", user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 40,
        emailLimit: 25,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const res = await submitMarketplaceListing(db, {
      sellerId: seller.id,
      actorId: user.id,
      listingId: id.data,
    });
    if (!res.ok) {
      const status =
        res.error === "NOT_FOUND"
          ? 404
          : res.error === "SELLER_NOT_APPROVED"
            ? 403
            : res.error === "INVALID_STATE"
              ? 409
              : 400;
      return jsonError(res.error, status);
    }

    await recordSecurityEvent("marketplace_listing_submitted", user.id, res.listing.id);
    return jsonOk({
      id: res.listing.id,
      status: res.listing.status,
      revision: res.listing.revision,
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-submit", error);
  }
}
