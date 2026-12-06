import {
  ADVERTISER_ROLE_OPTIONS,
  getMarketplace,
  governorateLabel,
  optionLabel,
  subcategoryLabel,
  type AdvertiserRole,
  type AttributeField,
  type ListingStatus,
  type MarketplaceSlug,
} from "../marketplaces";
import type { PublicListingSummary } from "./listing-store";

export type Locale = "ar" | "en";

export function formatEgp(amount: number, locale: Locale): string {
  const formatted = new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-EG", {
    maximumFractionDigits: 0,
  }).format(amount);
  return locale === "ar" ? `${formatted} ج.م` : `EGP ${formatted}`;
}

export function formatListingPrice(
  listing: { priceType: string; priceEgp: number; pricePeriod: string; marketplaceSlug: MarketplaceSlug },
  locale: Locale,
): string {
  if (listing.priceType === "on-request" || listing.priceEgp <= 0) {
    return locale === "ar" ? "السعر عند التواصل" : "Price on request";
  }
  const base = formatEgp(listing.priceEgp, locale);
  const market = getMarketplace(listing.marketplaceSlug);
  const period =
    listing.pricePeriod !== "total" && market
      ? optionLabel(market.pricePeriods, listing.pricePeriod, locale)
      : "";
  const neg =
    listing.priceType === "negotiable"
      ? locale === "ar"
        ? " (قابل للتفاوض)"
        : " (Negotiable)"
      : "";
  return `${base}${period ? ` / ${period}` : ""}${neg}`;
}

export function formatLocation(
  listing: { governorate: string; city: string; area: string },
  locale: Locale,
): string {
  const gov = governorateLabel(listing.governorate, locale);
  if (listing.governorate === "all") return gov;
  return [gov, listing.city, listing.area].filter(Boolean).join(locale === "ar" ? "، " : ", ");
}

export function advertiserRoleLabel(role: AdvertiserRole, locale: Locale): string {
  return optionLabel(ADVERTISER_ROLE_OPTIONS, role, locale);
}

export function formatAttributeValue(
  field: AttributeField,
  rawValue: unknown,
  locale: Locale,
): string {
  if (rawValue === undefined || rawValue === null || rawValue === "") return "";
  if (field.type === "boolean") {
    return rawValue ? (locale === "ar" ? "نعم" : "Yes") : locale === "ar" ? "لا" : "No";
  }
  if (field.type === "select" && field.options) {
    return optionLabel(field.options, rawValue, locale);
  }
  if (field.type === "int" && typeof rawValue === "number") {
    const num =
      field.key === "year"
        ? String(rawValue)
        : new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-EG").format(rawValue);
    const unit = locale === "ar" ? field.unitAr : field.unitEn;
    return unit ? `${num} ${unit}` : num;
  }
  return String(rawValue);
}

export function listingSpecPairs(
  hub: MarketplaceSlug,
  attributes: Record<string, unknown>,
  locale: Locale,
): Array<{ key: string; label: string; value: string }> {
  const market = getMarketplace(hub);
  if (!market) return [];
  const pairs: Array<{ key: string; label: string; value: string }> = [];
  for (const field of market.attributes) {
    const val = formatAttributeValue(field, attributes[field.key], locale);
    if (val) pairs.push({ key: field.key, label: field[locale], value: val });
  }
  return pairs;
}

export function listingKeyHighlights(
  listing: Pick<PublicListingSummary, "marketplaceSlug" | "category" | "attributes">,
  locale: Locale,
): string[] {
  const cat = subcategoryLabel(listing.marketplaceSlug, listing.category, locale);
  const specs = listingSpecPairs(listing.marketplaceSlug, listing.attributes, locale)
    .slice(0, 3)
    .map((s) => s.value);
  return [cat, ...specs].filter(Boolean);
}

export function formatListingDate(date: Date | string | null, locale: Locale): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function listingStatusLabel(status: ListingStatus, locale: Locale): string {
  const map: Record<ListingStatus, { ar: string; en: string }> = {
    draft: { ar: "مسودة", en: "Draft" },
    pending: { ar: "قيد المراجعة", en: "Pending review" },
    published: { ar: "منشور", en: "Published" },
    rejected: { ar: "مرفوض", en: "Rejected" },
    paused: { ar: "متوقف مؤقتًا", en: "Paused" },
    archived: { ar: "مؤرشف", en: "Archived" },
  };
  return map[status]?.[locale] ?? status;
}

export function formatDisplayPhone(canonical: string): string {
  if (!canonical) return "";
  if (canonical.startsWith("20") && canonical.length === 12) {
    return `0${canonical.slice(2)}`;
  }
  return canonical;
}

export function whatsappHref(canonical: string, title: string, locale: Locale): string {
  const text =
    locale === "ar"
      ? `مرحبًا، أستفسر عن إعلانك على E-VORA: ${title}`
      : `Hello, I am inquiring about your E-VORA listing: ${title}`;
  return `https://wa.me/${encodeURIComponent(canonical)}?text=${encodeURIComponent(text)}`;
}
