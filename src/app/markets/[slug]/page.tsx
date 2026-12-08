import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyStateBox, BreadcrumbNav } from "@/components/ui/marketplace";
import { getI18n } from "@/lib/i18n/server";
import { getMarketBySlug } from "@/lib/markets";
import { canonicalMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const marketCopy = {
  en: {
    markets: "Markets",
    previewLabel: "Market preview",
    searchTitle: "Search & filters",
    searchLabel: "Search this market",
    searchPlaceholder: "Search listings",
    sortLabel: "Sort by",
    sortNewest: "Newest first",
    sortPriceLow: "Price: low to high",
    sortPriceHigh: "Price: high to low",
    allOptions: "All options",
    filtersDisabled: "Search, sorting and market-specific filters are prepared, but stay disabled until genuine listings are available.",
    emptyTitle: "No live listings in this market yet",
    emptyDescription: "This preview does not have published ads for this market. When genuine listings are connected, they will appear here with their verified details. No sample products or prices are shown as real.",
    browseMarkets: "Explore all markets",
    digitalTitle: "Continue to the digital catalogue",
    digitalDescription: "The existing digital catalogue is available separately. Items there are marked as a preview and are not live stock or redeemable offers.",
    browseDigital: "Browse digital catalogue",
    sellerTitle: "Want to list something?",
    sellerDescription: "Review the current seller workspace and application steps. Market visibility does not imply that listing publication is enabled for this category.",
    sellerCta: "Open seller workspace",
  },
  ar: {
    markets: "الأسواق",
    previewLabel: "معاينة السوق",
    searchTitle: "البحث والفلاتر",
    searchLabel: "ابحث في هذا السوق",
    searchPlaceholder: "ابحث في الإعلانات",
    sortLabel: "الترتيب حسب",
    sortNewest: "الأحدث أولاً",
    sortPriceLow: "السعر: من الأقل للأعلى",
    sortPriceHigh: "السعر: من الأعلى للأقل",
    allOptions: "كل الخيارات",
    filtersDisabled: "تم تجهيز البحث والترتيب والفلاتر المناسبة للسوق، لكنها غير مفعّلة حتى تتوفر إعلانات حقيقية.",
    emptyTitle: "لا توجد إعلانات حية في هذا السوق بعد",
    emptyDescription: "لا تتضمن هذه المعاينة إعلانات منشورة لهذا السوق. ستظهر هنا عند ربط إعلانات حقيقية مع تفاصيل موثوقة. لا نعرض منتجات أو أسعارًا تجريبية على أنها حقيقية.",
    browseMarkets: "استكشف كل الأسواق",
    digitalTitle: "تابع إلى الكتالوج الرقمي",
    digitalDescription: "الكتالوج الرقمي الحالي متاح في صفحة منفصلة. تظهر عناصره بوصفها معاينة، وليست مخزونًا مباشرًا أو عروضًا قابلة للاستبدال.",
    browseDigital: "تصفّح الكتالوج الرقمي",
    sellerTitle: "هل ترغب في نشر إعلان؟",
    sellerDescription: "راجع مساحة البائع وخطوات التقديم الحالية. ظهور السوق لا يعني أن نشر الإعلانات فيه مفعّل بالفعل.",
    sellerCta: "افتح مساحة البائع",
  },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [market, { locale }] = [getMarketBySlug(slug), await getI18n()];
  if (!market) {
    return { title: locale === "ar" ? "السوق غير موجود" : "Market not found" };
  }
  return locale === "ar"
    ? {
        title: market.nameAr,
        description: market.descriptionAr,
        ...canonicalMetadata(`/markets/${encodeURIComponent(market.slug)}`),
      }
    : {
        title: market.name,
        description: market.description,
        ...canonicalMetadata(`/markets/${encodeURIComponent(market.slug)}`),
      };
}

export default async function MarketDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const market = getMarketBySlug(slug);
  if (!market) notFound();

  const { locale, t } = await getI18n();
  const isArabic = locale === "ar";
  const copy = marketCopy[locale];
  const marketName = isArabic ? market.nameAr : market.name;
  const marketDescription = isArabic ? market.descriptionAr : market.description;

  return (
    <div className="shell space-y-6 py-5 sm:space-y-8 sm:py-8">
      <BreadcrumbNav
        items={[
          { label: t.nav.home, href: "/" },
          { label: copy.markets, href: "/markets" },
          { label: marketName },
        ]}
        ariaLabel={t.a11y.breadcrumb}
      />

      <header className={`market-detail-hero market-art--${market.slug}`}>
        <div className="market-detail-copy">
          <span className="market-detail-badge">{copy.previewLabel}</span>
          <h1 className="mt-3 text-2xl font-black tracking-tight sm:text-4xl">
            {marketName}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
            {marketDescription}
          </p>
          <Link href="/markets" className="market-back-link mt-5">
            <span aria-hidden="true">{isArabic ? "→" : "←"}</span>
            {copy.markets}
          </Link>
        </div>
        <div className="market-detail-symbol" aria-hidden="true">
          <span>{market.icon}</span>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-12 lg:items-start">
        <aside
          className="market-filter-panel mp-card p-4 sm:p-5 lg:col-span-4"
          aria-labelledby="market-filter-title"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="market-filter-title" className="text-base font-extrabold sm:text-lg">
                {copy.searchTitle}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {copy.filtersDisabled}
              </p>
            </div>
            <span className="badge-neutral shrink-0">
              {isArabic ? "قريبًا" : "Not active"}
            </span>
          </div>

          <form className="mt-4 space-y-3" aria-label={copy.searchTitle}>
            <fieldset disabled className="market-filter-controls space-y-3">
              <label className="block text-xs font-semibold">
                {copy.searchLabel}
                <input
                  type="search"
                  placeholder={copy.searchPlaceholder}
                  className="input-dark mt-1.5 min-h-10 w-full px-3 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold">
                {copy.sortLabel}
                <select defaultValue="newest" className="input-dark mt-1.5 min-h-10 w-full px-3 text-sm">
                  <option value="newest">{copy.sortNewest}</option>
                  <option value="price-asc">{copy.sortPriceLow}</option>
                  <option value="price-desc">{copy.sortPriceHigh}</option>
                </select>
              </label>
              {market.filters.map((filter) => (
                <label key={filter.name} className="block text-xs font-semibold">
                  {isArabic ? filter.nameAr : filter.name}
                  <select defaultValue="all" className="input-dark mt-1.5 min-h-10 w-full px-3 text-sm">
                    <option value="all">{copy.allOptions}</option>
                    {filter.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {isArabic ? option.labelAr : option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
          </form>
        </aside>

        <section className="min-w-0 lg:col-span-8" aria-label={marketName}>
          <div data-testid="market-empty-state">
            <EmptyStateBox
              icon={market.icon}
              title={copy.emptyTitle}
              description={copy.emptyDescription}
              actionHref="/markets"
              actionLabel={copy.browseMarkets}
            />
          </div>

          {market.slug === "digital" && (
            <div className="mp-card mt-4 flex flex-col items-start justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
              <div>
                <h2 className="text-base font-extrabold">{copy.digitalTitle}</h2>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted sm:text-sm">
                  {copy.digitalDescription}
                </p>
              </div>
              <Link
                href="/products"
                data-testid="market-digital-catalog-link"
                className="btn-secondary min-h-11 shrink-0 px-4 py-2 text-xs sm:text-sm"
              >
                {copy.browseDigital}
                <span aria-hidden="true">{isArabic ? "←" : "→"}</span>
              </Link>
            </div>
          )}
        </section>
      </div>

      <section className="market-seller-cta">
        <div>
          <h2 className="text-base font-extrabold">{copy.sellerTitle}</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted sm:text-sm">
            {copy.sellerDescription}
          </p>
        </div>
        <Link href="/seller" className="btn-primary min-h-11 shrink-0 px-4 py-2 text-xs sm:text-sm">
          {copy.sellerCta}
          <span aria-hidden="true">{isArabic ? "←" : "→"}</span>
        </Link>
      </section>
    </div>
  );
}
