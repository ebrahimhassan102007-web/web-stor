import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireLiveSeller, requireSellerUser } from "@/lib/marketplace/seller-http";
import { validateListingInput } from "@/lib/marketplace/listing-validation";
import {
  archiveMarketplaceListing,
  getSellerMarketplaceListing,
  isMarketplaceStorageReady,
  listListingImageMeta,
  updateMarketplaceListing,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ listingId: string }> };

function parseUuid(raw: string): string | null {
  const res = z.string().uuid().safeParse(raw);
  return res.success ? res.data : null;
}

export async function GET(_request: NextRequest, context: Context) {
  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const { listingId } = await context.params;
  const id = parseUuid(listingId);
  if (!id) return jsonError("LISTING_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    const listing = await getSellerMarketplaceListing(db, auth.context.seller.id, id);
    if (!listing || listing.status === "archived") return jsonError("LISTING_NOT_FOUND", 404);
    const images = await listListingImageMeta(db, listing.id);
    return jsonOk({ listing, images });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-get", error);
  }
}

export async function PATCH(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireLiveSeller();
  if ("response" in auth) return auth.response;
  const { user, seller } = { user: auth.context.user, seller: auth.seller };

  const { listingId } = await context.params;
  const id = parseUuid(listingId);
  if (!id) return jsonError("LISTING_NOT_FOUND", 404);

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
      !(await enforceAuthRateLimit(request, "seller-listing-update", user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 80,
        emailLimit: 60,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const updated = await updateMarketplaceListing(db, {
      sellerId: seller.id,
      actorId: user.id,
      listingId: id,
      data: validated.data,
    });
    if (!updated.ok) {
      const status = updated.error === "NOT_FOUND" ? 404 : 400;
      return jsonError(updated.error, status);
    }

    await recordSecurityEvent("marketplace_listing_updated", user.id, updated.listing.id);
    return jsonOk({
      listing: updated.listing,
      reapprovalRequired: updated.wasLive,
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-patch", error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const { listingId } = await context.params;
  const id = parseUuid(listingId);
  if (!id) return jsonError("LISTING_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-listing-archive", auth.context.user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 40,
        emailLimit: 30,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const archived = await archiveMarketplaceListing(db, {
      sellerId: auth.context.seller.id,
      actorId: auth.context.user.id,
      listingId: id,
    });
    if (!archived.ok) return jsonError("LISTING_NOT_FOUND", 404);

    await recordSecurityEvent("marketplace_listing_archived", auth.context.user.id, id);
    return jsonOk({ id, status: "archived" });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-listing-delete", error);
  }
}
