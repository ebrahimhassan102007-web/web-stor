import type { Metadata } from "next";
import Link from "next/link";
import { getActivePublicPromos, getMarketplaceHomeSections } from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";
import { Reveal } from "@/components/reveal";
import { AlertBanner, BreadcrumbNav, SectionHeader } from "@/components/ui/marketplace";
import { formatCents } from "@/lib/money";
import { getI18n } from "@/lib/i18n/server";
import { canonicalMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return {
    title: locale === "ar" ? "العروض" : "Offers",
    description: locale === "ar"
      ? "تصفح العروض العامة النشطة والاختيارات المميزة في كتالوج E-VORA."
      : "Browse active public promotions and featured picks in the E-VORA catalogue.",
    ...canonicalMetadata("/offers"),
  };
}

export default async function OffersPage() {
  const [{ locale, t }, promos, sections] = await Promise.all([
    getI18n(),
    getActivePublicPromos(),
    getMarketplaceHomeSections(),
  ]);

  const isAr = locale === "ar";
  const topCode = promos[0]?.code;

  return (
    <div className="shell py-5 sm:py-7 space-y-8">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.mp.nav.deals },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        <div className="hero-shell p-5 sm:p-6">
          <span className="eyebrow-pill">🔥 {t.mp.nav.deals}</span>
          <h1 className="title-luxe mt-2 text-2xl text-white sm:text-3xl">
            {t.mp.home.todaysDeals}
          </h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            {isAr
              ? "العروض النشطة في قاعدة البيانات والمنتجات الرقمية المميزة. يتم تطبيق أكواد الخصم والتحقق منها على السيرفر فقط عند الدفع."
              : "Active public promotion codes from the database plus featured digital value picks. Promo codes are validated strictly server-side at checkout."}
          </p>
        </div>
      </div>

      {/* Active Public Promo Codes */}
      <section aria-labelledby="offers-promos">
        <SectionHeader
          title={
            <span id="offers-promos">
              {isAr ? "أكواد الخصم الترويجية النشطة" : "Active Promo Codes"}
            </span>
          }
          subtitle={
            isAr
              ? "أدخل الكود في صفحة إتمام الطلب لتطبيق الخصم تلقائياً"
              : "Enter a code at checkout to validate and apply the discount server-side"
          }
          isRtl={isAr}
        />

        {promos.length === 0 ? (
          <AlertBanner tone="info" title={isAr ? "لا توجد كوبونات عامة حالياً" : "No public promo codes right now"}>
            {isAr
              ? "لا توجد أكواد خصم نشطة في هذه اللحظة — تصفح العروض والاختيارات المميزة أدناه."
              : "No active promo codes are currently published in the database — explore featured digital picks below."}
          </AlertBanner>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {promos.map((p) => (
              <article key={p.code} className="mp-card flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-sm font-black tracking-wider text-primary">
                      {p.code}
                    </span>
                    <span className="badge-deal">
                      {p.discountType === "percent"
                        ? `-${p.discountValue}%`
                        : `-${formatCents(p.discountValue, locale)}`}
                    </span>
                  </div>
                  <p className="mt-2.5 text-xs text-muted">
                    {p.minSubtotalCents > 0
                      ? isAr
                        ? `الحد الأدنى للسلة: ${formatCents(p.minSubtotalCents, locale)}`
                        : `Minimum cart subtotal: ${formatCents(p.minSubtotalCents, locale)}`
                      : isAr
                        ? "بدون حد أدنى للطلب"
                        : "No minimum subtotal required"}
                    {p.maxDiscountCents
                      ? ` · ${isAr ? "بحد أقصى" : "Cap"} ${formatCents(p.maxDiscountCents, locale)}`
                      : ""}
                  </p>
                </div>
                <Link href="/products" className="btn-secondary mt-3 w-full py-1.5 text-xs">
                  {isAr ? "تسوّق الكتالوج" : "Shop eligible items"} →
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Featured & Value Marketplace Picks */}
      <section aria-labelledby="offers-products">
        <SectionHeader
          title={<span id="offers-products">{t.mp.home.todaysDeals}</span>}
          subtitle={t.mp.home.todaysDealsSub}
          actionHref="/products?deals=1"
          actionLabel={t.home.viewAll}
          isRtl={isAr}
        />
        <Reveal className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
          {sections.deals.map(({ product, categoryName, categoryNameAr }) => (
            <ProductCard
              key={product.id}
              product={product}
              categoryName={categoryName}
              categoryNameAr={categoryNameAr}
              dealCode={topCode}
            />
          ))}
        </Reveal>
      </section>
    </div>
  );
}
