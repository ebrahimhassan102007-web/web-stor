import { z } from "zod";
import { normalizeSecurityInput, normalizeVerificationDigits } from "../security/digits";
import {
  ADVERTISER_ROLES,
  CONTACT_METHODS,
  MARKETPLACE_SLUGS,
  PRICE_TYPES,
  getMarketplace,
  isGovernorateKey,
  isMarketplaceSlug,
  isValidPricePeriod,
  isValidSubcategory,
  marketplaceAttributeSchemas,
  type AdvertiserRole,
  type ContactMethod,
  type MarketplaceSlug,
  type PriceType,
} from "../marketplaces";

/**
 * Server-side validation for national classifieds listings.
 *
 * Mirrors `seller-validation.ts`: NFKC + Arabic-Indic digit normalization,
 * bidi/zero-width stripping, strict bounds, and zero client-controlled
 * ownership/moderation fields (`sellerId`, `status`, `approvedRevision`,
 * `publishedAt` are never accepted from a request).
 */

const BIDI_AND_INVISIBLE =
  /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;

export const cleanListingText = (min: number, max: number) =>
  z
    .string()
    .transform((value) => normalizeSecurityInput(value))
    .pipe(z.string().min(min).max(max).regex(/^[^\u0000-\u001f\u007f]*$/));

/** Multi-line description: preserve paragraph breaks, strip other C0/C1 controls & bidi. */
export const cleanListingMultiline = (min: number, max: number) =>
  z
    .string()
    .transform((value) =>
      normalizeVerificationDigits(value.normalize("NFKC"))
        .replace(/\r\n?/g, "\n")
        .replace(BIDI_AND_INVISIBLE, "")
        .replace(/[^\S\n]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
         
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "")
        .trim(),
    )
    .pipe(z.string().min(min).max(max));

/** Hard ceiling: 1 trillion EGP — far above any legitimate listing, well inside JS safe integers. */
export const MAX_LISTING_PRICE_EGP = 1_000_000_000_000;

/**
 * Normalize Egyptian mobile numbers to international MSISDN without `+`:
 * `01012345678`, `+201012345678`, `00201012345678`, `٢٠١٠١٢٣٤٥٦٧٨` → `201012345678`.
 */
export function normalizeEgyptianMobile(raw: string): string | null {
  const digits = normalizeVerificationDigits(raw.normalize("NFKC")).replace(/[\s()+.-]/g, "");
  let national = digits;
  if (national.startsWith("0020")) national = national.slice(4);
  else if (national.startsWith("20")) national = national.slice(2);
  if (national.startsWith("0")) national = national.slice(1);
  if (!/^1[0125]\d{8}$/.test(national)) return null;
  return `20${national}`;
}

export const egyptianMobileInputSchema = z
  .string()
  .max(32)
  .refine((value) => normalizeEgyptianMobile(value) !== null, "INVALID_EGYPTIAN_MOBILE");

export const listingCoreSchema = z
  .object({
    marketplaceSlug: z.enum(MARKETPLACE_SLUGS),
    category: cleanListingText(2, 48),
    title: cleanListingText(4, 160),
    description: cleanListingMultiline(20, 6000),
    priceType: z.enum(PRICE_TYPES),
    priceEgp: z.number().int().min(0).max(MAX_LISTING_PRICE_EGP),
    pricePeriod: cleanListingText(2, 24),
    governorate: cleanListingText(2, 48),
    city: cleanListingText(2, 96),
    area: cleanListingText(0, 96).optional().default(""),
    advertiserRole: z.enum(ADVERTISER_ROLES),
    contactMethod: z.enum(CONTACT_METHODS),
    contactPhone: z.string().max(32).optional().default(""),
    attributes: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ValidatedListingInput = {
  marketplaceSlug: MarketplaceSlug;
  category: string;
  title: string;
  description: string;
  priceType: PriceType;
  priceEgp: number;
  pricePeriod: string;
  governorate: string;
  city: string;
  area: string;
  advertiserRole: AdvertiserRole;
  contactMethod: ContactMethod;
  /** Canonical `20XXXXXXXXXX` when phone/whatsapp is selected, else `""`. */
  contactPhone: string;
  attributes: Record<string, unknown>;
};

export type ListingValidationResult =
  | { ok: true; data: ValidatedListingInput }
  | { ok: false; code: string; fields: string[] };

export function validateListingInput(raw: unknown): ListingValidationResult {
  const parsed = listingCoreSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "body")))],
    };
  }
  const value = parsed.data;
  const market = getMarketplace(value.marketplaceSlug);
  if (!market) return { ok: false, code: "INVALID_INPUT", fields: ["marketplaceSlug"] };

  if (!isValidSubcategory(value.marketplaceSlug, value.category)) {
    return { ok: false, code: "INVALID_CATEGORY", fields: ["category"] };
  }
  if (!isValidPricePeriod(value.marketplaceSlug, value.pricePeriod)) {
    return { ok: false, code: "INVALID_PRICE_PERIOD", fields: ["pricePeriod"] };
  }
  if (!isGovernorateKey(value.governorate, market.allowNationwideLocation)) {
    return { ok: false, code: "INVALID_GOVERNORATE", fields: ["governorate"] };
  }
  if (value.governorate === "all" && value.city === "") {
    return { ok: false, code: "INVALID_GOVERNORATE", fields: ["city"] };
  }
  if (value.priceType === "on-request" ? value.priceEgp !== 0 : value.priceEgp <= 0) {
    return { ok: false, code: "INVALID_PRICE", fields: ["priceEgp"] };
  }

  let contactPhone = "";
  if (value.contactMethod === "phone" || value.contactMethod === "whatsapp") {
    const normalized = normalizeEgyptianMobile(value.contactPhone);
    if (!normalized) return { ok: false, code: "INVALID_CONTACT_PHONE", fields: ["contactPhone"] };
    contactPhone = normalized;
  }

  const attrs = marketplaceAttributeSchemas[value.marketplaceSlug].safeParse(value.attributes);
  if (!attrs.success) {
    return {
      ok: false,
      code: "INVALID_ATTRIBUTES",
      fields: [...new Set(attrs.error.issues.map((i) => `attributes.${String(i.path[0] ?? "")}`))],
    };
  }

  // Cross-field rules that affect customer search and expectations.
  const attributes = attrs.data;
  if (value.marketplaceSlug === "homes") {
    const dealType = attributes.dealType;
    if (dealType === "sale" && value.pricePeriod !== "total") {
      return { ok: false, code: "INVALID_PRICE_PERIOD", fields: ["pricePeriod"] };
    }
    if (dealType === "rent" && value.pricePeriod === "total") {
      return { ok: false, code: "INVALID_PRICE_PERIOD", fields: ["pricePeriod"] };
    }
    if (value.category === "sale" && dealType !== "sale") {
      return { ok: false, code: "CATEGORY_ATTRIBUTE_MISMATCH", fields: ["category", "attributes.dealType"] };
    }
    if (value.category.startsWith("rent") && dealType !== "rent") {
      return { ok: false, code: "CATEGORY_ATTRIBUTE_MISMATCH", fields: ["category", "attributes.dealType"] };
    }
  }
  if (value.marketplaceSlug === "services") {
    const maxPrice = attributes.priceMaxEgp;
    if (typeof maxPrice === "number" && value.priceEgp > 0 && maxPrice < value.priceEgp) {
      return { ok: false, code: "INVALID_PRICE_RANGE", fields: ["attributes.priceMaxEgp"] };
    }
  }

  return {
    ok: true,
    data: {
      ...value,
      city: value.governorate === "all" && value.city === "—" ? "أونلاين" : value.city,
      contactPhone,
      attributes,
    },
  };
}

export const sellerHubSelectionSchema = z
  .object({
    marketplaces: z.array(z.enum(MARKETPLACE_SLUGS)).min(1).max(MARKETPLACE_SLUGS.length),
    advertiserRole: z.enum(ADVERTISER_ROLES),
  })
  .strict()
  .transform((value) => ({
    advertiserRole: value.advertiserRole,
    marketplaces: [...new Set(value.marketplaces)],
  }));

const contactValueSchema = z
  .string()
  .max(160)
  .transform((v) => normalizeSecurityInput(v))
  .refine((v) => {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254) return true;
    return normalizeEgyptianMobile(v) !== null || /^\+[1-9]\d{7,14}$/.test(v.replace(/[\s()-]/g, ""));
  }, "Provide a valid email address or mobile number");

export const listingInquirySchema = z
  .object({
    listingId: z.string().uuid(),
    senderName: cleanListingText(2, 120),
    contactValue: contactValueSchema,
    message: cleanListingMultiline(10, 2000),
    preferredContact: z.enum(["phone", "whatsapp", "email"]).optional().default("phone"),
  })
  .strict();

export type ListingInquiryInput = z.infer<typeof listingInquirySchema>;

export const inquiryStatusSchema = z
  .object({
    status: z.enum(["new", "read", "closed"]),
  })
  .strict();

export function isKnownMarketplace(value: unknown): value is MarketplaceSlug {
  return isMarketplaceSlug(value);
}
