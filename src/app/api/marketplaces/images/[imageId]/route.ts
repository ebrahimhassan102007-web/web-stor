import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { handleUnexpected } from "@/lib/http";
import { getPublishedListingImage, isMarketplaceStorageReady } from "@/lib/marketplace/listing-store";
import { isMissingMarketplaceSchemaError } from "@/lib/marketplace/listing-images";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ imageId: string }> };

export async function GET(_request: NextRequest, context: Context) {
  const { imageId } = await context.params;
  const parsed = z.string().uuid().safeParse(imageId);
  if (!parsed.success) return new NextResponse(null, { status: 404 });

  try {
    if (!(await isMarketplaceStorageReady(db))) return new NextResponse(null, { status: 404 });
    const img = await getPublishedListingImage(db, parsed.data);
    if (!img) return new NextResponse(null, { status: 404 });

    return new NextResponse(new Uint8Array(img.webp), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
        // Image rows receive a brand-new UUID per upload; immutable caching is safe.
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    if (isMissingMarketplaceSchemaError(error)) return new NextResponse(null, { status: 404 });
    return handleUnexpected("marketplace-public-image", error);
  }
}
