import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { jsonError, jsonOk, handleUnexpected } from "@/lib/http";
import { guardMutatingRequest, noteRejectedBody, rejectHoneypot } from "@/lib/security/request-guard";
import { JSON_BODY_STATUS, readJsonBody } from "@/lib/security/read-json";
import { isHoneypotTripped } from "@/lib/security/honeypot";
import { enforceRateLimit, clientKey } from "@/lib/security/rate-limit";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { listingInquirySchema } from "@/lib/marketplace/listing-validation";
import {
  createMarketplaceInquiry,
  isMarketplaceStorageReady,
} from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await guardMutatingRequest(request);
  if (guard) return guard;

  const body = await readJsonBody(request, 8 * 1024);
  if (!body.ok) {
    await noteRejectedBody(request, body);
    return jsonError("INVALID_BODY", JSON_BODY_STATUS[body.reason]);
  }
  if (isHoneypotTripped(body.value)) return rejectHoneypot(request);

  const parsed = listingInquirySchema.safeParse(body.value);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400);

  try {
    if (!(await isMarketplaceStorageReady(db))) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }

    const user = await getCurrentAccountUser().catch(() => null);
    const keys = [
      clientKey(request),
      `listing:${parsed.data.listingId}:${clientKey(request)}`,
      ...(user ? [`user:${user.id}`] : []),
    ];
    if (!(await enforceRateLimit("marketplace-inquiry", keys, 8, 60 * 60 * 1000))) {
      return jsonError("RATE_LIMITED", 429);
    }

    const created = await createMarketplaceInquiry(db, {
      listingId: parsed.data.listingId,
      buyerUserId: user?.id ?? null,
      data: parsed.data,
    });
    if (!created.ok) {
      return jsonError(
        created.error,
        created.error === "SELF_INQUIRY" ? 409 : 404,
      );
    }
    return jsonOk({ inquiryId: created.inquiryId }, { status: 201 });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) {
      return jsonError("MARKETPLACE_STORAGE_PENDING", 503);
    }
    return handleUnexpected("marketplace-inquiry-post", error);
  }
}
