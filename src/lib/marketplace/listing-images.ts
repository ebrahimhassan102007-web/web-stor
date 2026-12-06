import sharp, { type Metadata } from "sharp";

/**
 * Seller-uploaded listing photo pipeline.
 *
 * Zero external/paid storage: images are decoded by libvips (`sharp`), resized
 * to fit 1600×1600, flattened onto white, stripped of ALL metadata (EXIF/GPS/
 * ICC/XMP — sharp keeps metadata only when `withMetadata()` is requested), and
 * stored as WebP `bytea` in PostgreSQL (≤ 300 KB per photo, ≤ 6 photos/listing).
 *
 * Defense in depth:
 *  - 5 MB raw input ceiling enforced on the streamed body BEFORE decoding;
 *  - magic-byte allowlist (JPEG / PNG / WebP only — never SVG/XML/HTML);
 *  - `limitInputPixels` stops decompression bombs (25 MP input ceiling);
 *  - minimum 128×128 source dimensions (blocks 1×1 pixels / junk icons);
 *  - single-frame only (no animated multi-page payloads);
 *  - progressive quality/step-down keeps every stored image ≤ 300 KB.
 */

export const MAX_LISTING_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Base64 JSON body ceiling for one 5 MB image (4/3 expansion + framing). */
export const MAX_LISTING_IMAGE_JSON_BYTES = 7 * 1024 * 1024;
export const MAX_STORED_IMAGE_BYTES = 300 * 1024;
export const MAX_LISTING_IMAGES = 6;
export const MAX_LISTING_IMAGE_DIMENSION = 1600;
export const MIN_SOURCE_IMAGE_DIMENSION = 128;
export const MAX_SOURCE_PIXELS = 25_000_000;

export type RasterFormat = "jpeg" | "png" | "webp";

export type ImageRejectionCode =
  | "IMAGE_EMPTY"
  | "IMAGE_TOO_LARGE"
  | "IMAGE_UNSUPPORTED_TYPE"
  | "IMAGE_CORRUPT"
  | "IMAGE_TOO_SMALL"
  | "IMAGE_DIMENSIONS_EXCEEDED"
  | "IMAGE_ANIMATED_UNSUPPORTED"
  | "IMAGE_TOO_COMPLEX";

export type ImageOptimizationResult =
  | {
      ok: true;
      webp: Buffer;
      width: number;
      height: number;
      byteSize: number;
      sourceFormat: RasterFormat;
      metadataStripped: boolean;
    }
  | { ok: false; code: ImageRejectionCode };

/** Magic-byte allowlist. Never trusts `Content-Type` or filename extensions. */
export function sniffRasterImageFormat(bytes: Uint8Array): RasterFormat | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export async function optimizeListingImage(raw: Buffer): Promise<ImageOptimizationResult> {
  if (raw.length < 16) return { ok: false, code: "IMAGE_EMPTY" };
  if (raw.length > MAX_LISTING_UPLOAD_BYTES) return { ok: false, code: "IMAGE_TOO_LARGE" };

  const sourceFormat = sniffRasterImageFormat(raw);
  if (!sourceFormat) return { ok: false, code: "IMAGE_UNSUPPORTED_TYPE" };

  let meta: Metadata;
  try {
    meta = await sharp(raw, {
      limitInputPixels: MAX_SOURCE_PIXELS,
      failOn: "error",
      animated: false,
    }).metadata();
  } catch {
    return { ok: false, code: "IMAGE_CORRUPT" };
  }

  if (!meta.format || !(["jpeg", "png", "webp"] as const).includes(meta.format as "jpeg")) {
    return { ok: false, code: "IMAGE_UNSUPPORTED_TYPE" };
  }
  if ((meta.pages ?? 1) > 1) return { ok: false, code: "IMAGE_ANIMATED_UNSUPPORTED" };
  const srcWidth = meta.width ?? 0;
  const srcHeight = meta.height ?? 0;
  if (srcWidth < MIN_SOURCE_IMAGE_DIMENSION || srcHeight < MIN_SOURCE_IMAGE_DIMENSION) {
    return { ok: false, code: "IMAGE_TOO_SMALL" };
  }
  if (srcWidth * srcHeight > MAX_SOURCE_PIXELS) {
    return { ok: false, code: "IMAGE_DIMENSIONS_EXCEEDED" };
  }

  const attempts: Array<{ maxDim: number; quality: number }> = [
    { maxDim: 1600, quality: 80 },
    { maxDim: 1400, quality: 68 },
    { maxDim: 1200, quality: 58 },
    { maxDim: 1024, quality: 50 },
  ];

  for (const attempt of attempts) {
    let webp: Buffer;
    try {
      webp = await sharp(raw, {
        limitInputPixels: MAX_SOURCE_PIXELS,
        failOn: "error",
        animated: false,
      })
        .rotate()
        .flatten({ background: "#ffffff" })
        .resize({
          width: attempt.maxDim,
          height: attempt.maxDim,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: attempt.quality, effort: 4 })
        .toBuffer({ resolveWithObject: false });
    } catch {
      return { ok: false, code: "IMAGE_CORRUPT" };
    }

    if (webp.length > MAX_STORED_IMAGE_BYTES) continue;

    const outMeta = await sharp(webp).metadata();
    const width = outMeta.width ?? 0;
    const height = outMeta.height ?? 0;
    if (width < 32 || height < 32) return { ok: false, code: "IMAGE_TOO_SMALL" };

    const metadataStripped =
      outMeta.exif === undefined &&
      outMeta.icc === undefined &&
      outMeta.xmp === undefined &&
      outMeta.iptc === undefined;

    return {
      ok: true,
      webp,
      width,
      height,
      byteSize: webp.length,
      sourceFormat,
      metadataStripped,
    };
  }

  return { ok: false, code: "IMAGE_TOO_COMPLEX" };
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decode a base64 payload strictly (rejects data: URLs, whitespace padding tricks and >5MB). */
export function decodeBase64ImagePayload(value: unknown): Buffer | null {
  if (typeof value !== "string" || value.length === 0) return null;
  // 5 MB raw → ceil(5*1024*1024 / 3) * 4 = 6,990,508 base64 chars max.
  if (value.length > 7_000_000 || value.length % 4 !== 0 || !BASE64_RE.test(value)) return null;
  const buffer = Buffer.from(value, "base64");
  if (buffer.length === 0 || buffer.length > MAX_LISTING_UPLOAD_BYTES) return null;
  return buffer;
}

/** True when PostgreSQL reports an undefined table/column (42P01 / 42703), e.g. before 0012 is applied. */
export function isMissingMarketplaceSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  const causeCode = (error as { cause?: { code?: unknown } }).cause?.code;
  return code === "42P01" || code === "42703" || causeCode === "42P01" || causeCode === "42703";
}

export type BoundedImageReadResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; code: "IMAGE_TOO_LARGE" | "IMAGE_UNSUPPORTED_TYPE" | "IMAGE_EMPTY"; status: 413 | 415 | 400 };

/**
 * Read a single uploaded image safely from either `multipart/form-data`
 * (`file` field) or raw `image/jpeg|png|webp`. Enforces `MAX_LISTING_UPLOAD_BYTES`
 * before buffering/decoding and trusts magic bytes, never file extensions.
 */
export async function readBoundedListingImage(request: Request): Promise<BoundedImageReadResult> {
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  const declaredLen = Number(request.headers.get("content-length") ?? 0);
  // Multipart headers add a few hundred bytes of boundary framing.
  const hardWireCap = MAX_LISTING_UPLOAD_BYTES + 64 * 1024;
  if (Number.isFinite(declaredLen) && declaredLen > hardWireCap) {
    return { ok: false, code: "IMAGE_TOO_LARGE", status: 413 };
  }

  if (contentType.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    }
    if (file.size === 0) return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    if (file.size > MAX_LISTING_UPLOAD_BYTES) {
      return { ok: false, code: "IMAGE_TOO_LARGE", status: 413 };
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > MAX_LISTING_UPLOAD_BYTES) {
      return { ok: false, code: "IMAGE_TOO_LARGE", status: 413 };
    }
    if (!sniffRasterImageFormat(buffer)) {
      return { ok: false, code: "IMAGE_UNSUPPORTED_TYPE", status: 415 };
    }
    return { ok: true, buffer };
  }

  if (
    contentType === "image/jpeg" ||
    contentType === "image/png" ||
    contentType === "image/webp"
  ) {
    if (!request.body) return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_LISTING_UPLOAD_BYTES) {
          await reader.cancel();
          return { ok: false, code: "IMAGE_TOO_LARGE", status: 413 };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    } finally {
      reader.releaseLock();
    }
    const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    if (buffer.length === 0) return { ok: false, code: "IMAGE_EMPTY", status: 400 };
    if (!sniffRasterImageFormat(buffer)) {
      return { ok: false, code: "IMAGE_UNSUPPORTED_TYPE", status: 415 };
    }
    return { ok: true, buffer };
  }

  return { ok: false, code: "IMAGE_UNSUPPORTED_TYPE", status: 415 };
}
