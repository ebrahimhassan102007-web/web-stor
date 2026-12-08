import type { Metadata } from "next";
import Link from "next/link";
import { MarketCard } from "@/components/market-card";
import { AlertBanner, BreadcrumbNav } from "@/components/ui/marketplace";
import { Reveal } from "@/components/reveal";
import { getI18n } from "@/lib/i18n/server";
import { MARKETS } from "@/lib/markets";
import { canonicalMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return locale === "ar"
    ? {
        title: "الأسواق",
        description: "استكشف أسواق E-VORA الثمانية وتعرّف على الأقسام المتخصصة.",
        ...canonicalMetadata("/markets"),
      }
    : {
        title: "Markets",
        description: "Explore all eight E-VORA markets and their focused categories.",
        ...canonicalMetadata("/markets"),
      };
}

export default async function MarketsPage() {
  const { locale, t } = await getI18n();
  const isArabic = locale === "ar";

  return (
    <div className="shell space-y-6 py-5 sm:space-y-8 sm:py-8">
      <BreadcrumbNav
        items={[
          { label: t.nav.home, href: "/" },
          { label: isArabic ? "الأسواق" : "Markets" },
        ]}
        ariaLabel={t.a11y.breadcrumb}
      />

      <header className="market-directory-hero">
        <p className="eyebrow">
          {isArabic ? "وجهات E-VORA" : "E-VORA destinations"}
        </p>
        <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-4xl">
          {isArabic ? "ثمانية أسواق. وجهة واحدة." : "Eight markets. One destination."}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
          {isArabic
            ? "اختر السوق الذي يناسبك. صُممت كل وجهة بأقسام وفلاتر تناسب نوع الإعلانات فيها، من دون عرض منتجات أو أسعار غير منشورة."
            : "Choose a destination that fits what you need. Each market is organized around relevant categories and filters, without inventing listings or prices."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="badge-neutral">{isArabic ? "الألعاب" : "Gaming"}</span>
          <span className="badge-neutral">{isArabic ? "العقارات" : "Homes"}</span>
          <span className="badge-neutral">{isArabic ? "التقنية" : "Tech"}</span>
          <span className="badge-neutral">{isArabic ? "الأثاث" : "Furniture"}</span>
          <span className="badge-neutral">{isArabic ? "المركبات" : "Vehicles"}</span>
          <span className="badge-neutral">{isArabic ? "الخدمات" : "Services"}</span>
          <span className="badge-neutral">{isArabic ? "الأزياء" : "Fashion"}</span>
          <span className="badge-neutral">{isArabic ? "الرقمي" : "Digital"}</span>
        </div>
      </header>

      <AlertBanner
        tone="info"
        title={isArabic ? "معاينة صادقة" : "Honest preview"}
      >
        {isArabic
          ? "الأسواق الجديدة جاهزة للتصفح، لكن لا توجد إعلانات حية منشورة فيها الآن. ستظهر النتائج فقط عند ربط بيانات حقيقية؛ لا نعرض مخزونًا أو أسعارًا تجريبية على أنها حقيقية."
          : "The new markets are ready to explore, but no live listings are published here yet. Results will appear only when genuine listing data is connected; no demo inventory or prices are presented as real."}
      </AlertBanner>

      <section aria-labelledby="market-directory-title">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3 border-b border-edge pb-3">
          <div>
            <h2 id="market-directory-title" className="text-lg font-extrabold sm:text-xl">
              {isArabic ? "استكشف الأسواق" : "Explore the markets"}
            </h2>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              {isArabic
                ? "افتح أي بطاقة للاطلاع على تفاصيل السوق وحالة الإعلانات."
                : "Open a market to see its tailored facets and current listing status."}
            </p>
          </div>
          <span className="badge-champagne">
            {isArabic ? "٨ أسواق" : "8 markets"}
          </span>
        </div>

        <Reveal className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          {MARKETS.map((market) => (
            <MarketCard key={market.slug} market={market} locale={locale} />
          ))}
        </Reveal>
      </section>

      <section className="market-seller-cta">
        <div>
          <p className="eyebrow">
            {isArabic ? "لأصحاب المتاجر" : "For merchants"}
          </p>
          <h2 className="mt-1 text-lg font-extrabold">
            {isArabic ? "هل ترغب في البيع على E-VORA؟" : "Interested in selling on E-VORA?"}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            {isArabic
              ? "تعرّف على مساحة البائع وخطوات التقديم الحالية. لا يعني ظهور السوق أن نشر الإعلانات فيه مفعّل بالفعل."
              : "Review the seller workspace and its current application steps. A visible market does not mean listing publication is enabled there yet."}
          </p>
        </div>
        <Link href="/seller" className="btn-primary min-h-11 shrink-0 px-5 py-2.5 text-sm">
          {isArabic ? "مساحة البائع" : "Seller workspace"}
          <span aria-hidden="true">{isArabic ? "←" : "→"}</span>
        </Link>
      </section>
    </div>
  );
}
