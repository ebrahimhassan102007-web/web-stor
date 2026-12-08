import Image from "next/image";
import Link from "next/link";
import type { Locale } from "@/lib/i18n/dictionary";
import type { Market } from "@/lib/markets";

export function MarketCard({
  market,
  locale,
}: {
  market: Market;
  locale: Locale;
}) {
  const isArabic = locale === "ar";
  const name = isArabic ? market.nameAr : market.name;
  const description = isArabic ? market.descriptionAr : market.description;

  return (
    <Link
      href={`/markets/${market.slug}`}
      data-market-card={market.slug}
      className={`market-tile market-art--${market.slug} group lift`}
    >
      <span className="market-tile-art" aria-hidden="true">
        <Image
          src={market.image}
          alt=""
          fill
          sizes="(min-width: 1280px) 25vw, (min-width: 640px) 50vw, 100vw"
          loading="eager"
          unoptimized
          className="market-tile-photo"
          data-market-image={market.slug}
        />
        <span className="market-tile-photo-overlay" />
        <span className="market-tile-kicker">
          {isArabic ? "معاينة السوق" : "Market preview"}
        </span>
        <span className="market-tile-icon">{market.icon}</span>
      </span>
      <span className="market-tile-copy">
        <span className="market-tile-title">{name}</span>
        <span className="market-tile-description">{description}</span>
        <span className="market-tile-link">
          {isArabic ? "استكشف السوق" : "Explore market"}
          <span aria-hidden="true">{isArabic ? "←" : "→"}</span>
        </span>
      </span>
    </Link>
  );
}
