import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { enforceAuthRateLimit } from "@/lib/security/auth-rate-limit";
import { requireSellerUser } from "@/lib/marketplace/seller-http";
import { inquiryStatusSchema } from "@/lib/marketplace/listing-validation";
import {
  isMarketplaceStorageReady,
  listSellerMarketplaceInquiries,
  updateSellerInquiryStatus,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const rawListingId = request.nextUrl.searchParams.get("listingId");
  const listingId = rawListingId ? z.string().uuid().safeParse(rawListingId) : null;
  if (listingId && !listingId.success) return jsonError("LISTING_NOT_FOUND", 404);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonOk({ storageReady: false, inquiries: [] });
    }
    const inquiries = await listSellerMarketplaceInquiries(
      db,
      auth.context.seller.id,
      listingId?.success ? listingId.data : undefined,
    );
    return jsonOk({
      storageReady: true,
      inquiries: inquiries.map((q) => ({
        ...q,
        createdAt: q.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonOk({ storageReady: false, inquiries: [] });
    }
    return handleUnexpected("seller-inquiries-list", error);
  }
}

export async function PATCH(request: NextRequest) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const auth = await requireSellerUser();
  if ("response" in auth) return auth.response;
  if (!auth.context.seller) return jsonError("SELLER_NOT_REGISTERED", 403);

  const rawId = request.nextUrl.searchParams.get("id") ?? "";
  const id = z.string().uuid().safeParse(rawId);
  if (!id.success) return jsonError("INQUIRY_NOT_FOUND", 404);

  const body = await readJsonBody(request, 2048);
  if (!body.ok) {
    await noteRejectedBody(request, body);
    return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
  }
  const parsed = inquiryStatusSchema.safeParse(body.value);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    if (
      !(await enforceAuthRateLimit(request, "seller-inquiry-status", auth.context.user.email, {
        windowMs: 60 * 60 * 1000,
        ipLimit: 120,
        emailLimit: 100,
      }))
    ) {
      return jsonError("RATE_LIMITED", 429);
    }

    const ok = await updateSellerInquiryStatus(db, {
      sellerId: auth.context.seller.id,
      inquiryId: id.data,
      status: parsed.data.status,
    });
    if (!ok) return jsonError("INQUIRY_NOT_FOUND", 404);
    return jsonOk({ id: id.data, status: parsed.data.status });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("seller-inquiries-patch", error);
  }
}
