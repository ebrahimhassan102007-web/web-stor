import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller, requireSellerUser } from "@/lib/marketplace/seller-http";
import {
  isMarketplaceStorageReady,
  setMarketplaceListingPaused,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ listingId: string }> };

const pauseSchema = z.object({ pause: z.boolean() }).strict();

export async function POST(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const { listingId } = await context.params;
  const id = z.string().uuid().safeParse(listingId);
  if (!id.success) return jsonError("LISTING_NOT_FOUND", 404);

  const body = await readJsonBody(request, 2048);
  if (!body.ok) {
    await noteRejectedBody(request, body);
    return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
  }
  const parsed = pauseSchema.safeParse(body.value);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400);

  let sellerId: string;
  let userId: string;
  let email: string;
  if (parsed.data.pause) {
    // Pausing is always permitted to the owner even if a security gate changed.
    const auth = await requireSellerUser();
    if ("response" in auth) return auth.response;
    if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);
    sellerId = auth.context.seller.id;
    userId = auth.context.user.id;
    email = auth.context.user.email;
  } else {
    const auth = await requireLiveSeller();
    if ("response" in auth) return auth.response;
    sellerId = auth.seller.id;
    userId = auth.context.user.id;
    email = auth.context.user.email;
  }

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-listing-pause", email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 80,
        emailLimit: 60,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const res = await setMarketplaceListingPaused(db, {
      sellerId,
      actorId: userId,
      listingId: id.data,
      pause: parsed.data.pause,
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

    await recordSecurityEvent(
      parsed.data.pause ? "marketplace_listing_paused" : "marketplace_listing_resumed",
      userId,
      res.listing.id,
    );
    return jsonOk({ id: res.listing.id, status: res.listing.status });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-pause", error);
  }
}
