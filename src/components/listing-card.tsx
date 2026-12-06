import Link from "next/link";
import { getMarketplace } from "@/lib/marketplaces";
import {
  advertiserRoleLabel,
  formatListingDate,
  formatListingPrice,
  formatLocation,
  listingKeyHighlights,
  type Locale,
} from "@/lib/marketplace/listing-presentation";
import type { PublicListingSummary } from "@/lib/marketplace/listing-store";

export function ListingCard({
  listing,
  locale,
}: {
  listing: PublicListingSummary;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const market = getMarketplace(listing.marketplaceSlug);
  const accent = market?.accent ?? "var(--primary)";
  const href = `/marketplaces/${listing.marketplaceSlug}/listings/${listing.id}`;
  const price = formatListingPrice(listing, locale);
  const location = formatLocation(listing, locale);
  const role = advertiserRoleLabel(listing.advertiserRole, locale);
  const highlights = listingKeyHighlights(listing, locale);

  return (
    <Link
      href={href}
      className="mp-card group flex h-full flex-col overflow-hidden transition-transform hover:-translate-y-0.5 hover:border-primary/40"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-raised">
        {listing.coverImageId ? (
          // Seller-uploaded WebP served from our same-origin API (EXIF stripped).
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/marketplaces/images/${listing.coverImageId}`}
            alt={listing.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-xs text-muted">
            {ar ? "لا توجد صورة" : "No image"}
          </div>
        )}
        <span
          className="absolute top-2.5 inline-flex items-center rounded-full px-2.5 py-1 text-[0.7rem] font-extrabold text-white shadow-sm ltr:left-2.5 rtl:right-2.5"
          style={{ backgroundColor: accent }}
        >
          {role}
        </span>
        {listing.imageCount > 1 && (
          <span className="absolute bottom-2.5 rounded-full bg-black/65 px-2.5 py-0.5 text-[0.7rem] font-bold text-white ltr:right-2.5 rtl:left-2.5">
            {listing.imageCount} {ar ? "صور" : "photos"}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-base font-black text-foreground sm:text-lg">{price}</p>
        <h3 className="mt-1 line-clamp-2 text-sm font-extrabold leading-6 text-foreground group-hover:text-primary">
          {listing.title}
        </h3>

        {highlights.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {highlights.map((chip) => (
              <span
                key={chip}
                className="rounded-md border border-edge bg-raised/70 px-2 py-0.5 text-[0.7rem] font-semibold text-muted"
              >
                {chip}
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto space-y-1 border-t border-edge pt-3 text-xs text-muted">
          <p className="truncate font-semibold text-foreground/90">{location}</p>
          <div className="flex items-center justify-between gap-2 text-[0.72rem]">
            <span className="truncate">{listing.seller.storeName}</span>
            <span className="shrink-0">{formatListingDate(listing.publishedAt, locale)}</span>
          </div>
        </div>
      </div>
    </Link>
  );
}
