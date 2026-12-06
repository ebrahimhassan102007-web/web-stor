import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit-log";
import { requireSellerUser } from "@/lib/marketplace/seller-http";
import { sellerHubSelectionSchema } from "@/lib/marketplace/listing-validation";
import {
  ensureSellerHubsBackfilled,
  isMarketplaceStorageReady,
  listSellerHubs,
  replaceSellerHubs,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);
  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonOk({ storageReady: false, hubs: [] });
    }
    const hubs = await listSellerHubs(db, auth.context.seller.id);
    const effective =
      hubs.length > 0 ? hubs : await ensureSellerHubsBackfilled(db, auth.context.seller.id);
    return jsonOk({
      storageReady: true,
      hubs: effective.map((h) => ({
        marketplaceSlug: h.marketplaceSlug,
        advertiserRole: h.advertiserRole,
      })),
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonOk({ storageReady: false, hubs: [] });
    }
    return handleUnexpected("seller-marketplaces-get", error);
  }
}

export async function PUT(request: NextRequest) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const body = await readJsonBody(request, 8 * 1024);
  if (!body.ok) {
    await noteRejectedBody(request, body);
    return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
  }
  const parsed = sellerHubSelectionSchema.safeParse(body.value);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-marketplaces", auth.context.user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 40,
        emailLimit: 25,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const updated = await replaceSellerHubs(db, {
      sellerId: auth.context.seller.id,
      actorId: auth.context.user.id,
      marketplaces: parsed.data.marketplaces,
      advertiserRole: parsed.data.advertiserRole,
    });
    if (!updated.ok) {
      return jsonError(updated.error, updated.error === "HUB_HAS_LISTINGS" ? 409 : 400);
    }
    await recordSecurityEvent("seller_marketplaces_updated", auth.context.user.id, auth.context.seller.id);
    return jsonOk({
      hubs: updated.hubs.map((h) => ({
        marketplaceSlug: h.marketplaceSlug,
        advertiserRole: h.advertiserRole,
      })),
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-marketplaces-put", error);
  }
}
