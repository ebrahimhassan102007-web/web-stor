import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  getActivePublicPromos,
  getCategoriesWithCounts,
  getMarketplaceHomeSections,
} from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";
import { RecentlyViewedShelf } from "@/components/shopper-lists";
import { SectionHeader, AlertBanner } from "@/components/ui/marketplace";
import { Badge, Card } from "@/components/ui/primitives";
import { ProductRail } from "@/components/ui/product-rail";
import { Reveal } from "@/components/reveal";
import { getI18n } from "@/lib/i18n/server";
import { locName } from "@/lib/i18n/dictionary";
import { MARKETS } from "@/lib/markets";
import { canonicalMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return canonicalMetadata("/");
}

/**
 * Hero entrance step. The CSS (`@keyframes evora-hero-in`) turns the index into
 * a 90ms offset, so the badge → title → subtitle → CTAs → desktop category
 * links sequence costs one attribute per element and no JavaScript.
 */
const heroStep = (step: number) =>
  ({ "--step": step }) as React.CSSProperties;

export default async function HomePage() {
  const [categories, sections, promos, { locale, t }] = await Promise.all([
    getCategoriesWithCounts(),
    getMarketplaceHomeSections(),
    getActivePublicPromos(),
    getI18n(),
  ]);

  const isRtl = locale === "ar";
  const topPromo = promos[0];

  const trustCards = [
    {
      icon: "🔒",
      title: t.mp.home.trustSecureCheckout,
      desc: t.mp.home.trustSecureCheckoutDesc,
    },
    {
      icon: "🗝️",
      title: t.mp.home.trustFastDelivery,
      desc: t.mp.home.trustFastDeliveryDesc,
    },
    {
      icon: "💬",
      title: t.mp.home.trustSupport,
      desc: t.mp.home.trustSupportDesc,
    },
    {
      icon: "🛡️",
      title: t.mp.home.trustAccountSecurity,
      desc: t.mp.home.trustAccountSecurityDesc,
    },
    {
      icon: "⚖️",
      title: t.mp.home.trustSellerProtection,
      desc: t.mp.home.trustSellerProtectionDesc,
    },
  ];

  return (
    <div className="shell py-3 sm:py-6 space-y-6 sm:space-y-10">
      {/* Honest Storefront Preview Notice */}
      <AlertBanner
        tone="warning"
        title={
          locale === "ar"
            ? "نسخة استعراضية — المنتجات للعرض فقط"
            : "Store preview — products are for browsing only"
        }
      >
        {t.hero.sub}
      </AlertBanner>

      {/* ================================================================ */}
      {/* A. COMPACT MARKETPLACE HERO                                      */}
      {/* ================================================================ */}
      <section className="hero-shell p-4 sm:p-6 lg:p-7">
        <div className="hero-aurora" aria-hidden="true" />
        <div className="relative z-10">
          <div className="min-w-0">
            <span className="hero-step eyebrow-pill" style={heroStep(0)}>{t.mp.home.heroBadge}</span>
            <h1
              className="hero-step title-luxe mt-2 text-xl text-white sm:mt-2.5 sm:text-3xl lg:text-4xl"
              style={heroStep(1)}
            >
              {t.hero.titleTop}{" "}
              <span className="text-gradient-dawn">{t.hero.titleAccent}</span>
            </h1>
            <p
              className="hero-step mt-2 hidden max-w-2xl text-xs leading-relaxed text-slate-300 sm:block sm:text-sm"
              style={heroStep(2)}
            >
              {t.mp.home.categoriesSub}
            </p>

            {/* Primary Marketplace CTAs */}
            <div className="hero-step mt-4 flex flex-wrap items-center gap-2 sm:gap-2.5" style={heroStep(3)}>
              <Link href="/products" className="btn-primary min-h-10 px-4 py-2 text-xs sm:text-sm">
                <span>{t.hero.ctaBrowse}</span>
                <span aria-hidden="true">{isRtl ? "←" : "→"}</span>
              </Link>
              <Link href="/markets" className="btn-secondary min-h-10 px-4 py-2 text-xs sm:text-sm">
                <span aria-hidden="true">✦</span>
                <span>{locale === "ar" ? "الأسواق" : "Markets"}</span>
              </Link>
              <Link href="/offers" className="btn-buy min-h-10 px-4 py-2 text-xs sm:text-sm">
                <span aria-hidden="true">🔥</span>
                <span>{t.mp.home.heroSecondaryCta}</span>
              </Link>
              <Link
                href="/seller"
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/15 sm:px-4 sm:text-sm"
              >
                <span aria-hidden="true">🏪</span>
                <span>{t.mp.home.heroSellCta}</span>
              </Link>
            </div>

            {/* Quick Category Pills — desktop only; phones keep the hero focused. */}
            <div className="hero-step mt-4 hidden flex-wrap gap-1.5 sm:flex" style={heroStep(4)}>
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/products?category=${cat.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-1 text-[0.7rem] font-semibold text-slate-200 transition hover:border-amber-400/50 hover:text-white"
                >
                  <span aria-hidden="true">{cat.icon}</span>
                  <span>{locName(cat, locale)}</span>
                  <span className="text-slate-400 tabular-nums">({cat.productCount})</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* B. THE EIGHT MARKET HUBS                                         */}
      {/* ================================================================ */}
      <section aria-labelledby="home-markets" data-testid="home-market-hubs">
        <SectionHeader
          eyebrow={locale === "ar" ? "وجهات جديدة" : "New destinations"}
          title={
            <span id="home-markets">
              {locale === "ar" ? "تسوّق حسب السوق" : "Explore the eight markets"}
            </span>
          }
          subtitle={
            locale === "ar"
              ? "ثمانية أسواق متخصصة، لكل منها صفحة وفلاتر تناسب نوع الإعلانات."
              : "Eight focused markets, each with its own page and category-specific filters."
          }
          actionHref="/markets"
          actionLabel={locale === "ar" ? "عرض جميع الأسواق" : "View all markets"}
          isRtl={isRtl}
        />
        <Reveal className="min-w-0">
          <nav
            aria-label={locale === "ar" ? "تسوّق حسب السوق" : "Shop by market"}
            className="market-mini-rail"
            data-testid="home-market-scroll"
            dir={isRtl ? "rtl" : "ltr"}
          >
            <ul className="market-mini-rail__list">
              {MARKETS.map((market) => (
                <li key={market.slug} className="market-mini-rail__item">
                  <Link
                    href={`/markets/${market.slug}`}
                    data-market-card={market.slug}
                    className={`market-mini-card market-art--${market.slug} group`}
                  >
                    <span className="market-mini-card__thumb" aria-hidden="true">
                      <Image
                        src={market.image}
                        alt=""
                        fill
                        sizes="115px"
                        loading="eager"
                        unoptimized
                        className="market-mini-card__photo"
                        data-market-image={market.slug}
                      />
                    </span>
                    <span className="market-mini-card__title">
                      {isRtl ? market.nameAr : market.name}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </Reveal>
      </section>

      {/* ================================================================ */}
      {/* C. TRENDING NOW (BEST SELLERS)                                    */}
      {/* ================================================================ */}
      {sections.bestSellers.length > 0 && (
        <section aria-labelledby="home-bestsellers">
          <SectionHeader
            title={<span id="home-bestsellers">{t.mp.home.bestSellers}</span>}
            subtitle={t.mp.home.bestSellersSub}
            badge={<Badge tone="brand">🔥 {sections.bestSellers.length}</Badge>}
            actionHref="/products?sort=popular"
            actionLabel={t.mp.home.seeBestSellers}
            isRtl={isRtl}
          />
          <ProductRail
            label={t.mp.home.bestSellers}
            items={sections.bestSellers.slice(0, 8).map(({ product, categoryName, categoryNameAr }) => (
              <ProductCard
                key={product.id}
                product={product}
                categoryName={categoryName}
                categoryNameAr={categoryNameAr}
              />
            ))}
          />
        </section>
      )}

      {/* ================================================================ */}
      {/* D. TODAY'S OFFERS                                                 */}
      {/* ================================================================ */}
      {sections.deals.length > 0 && (
        <section aria-labelledby="home-deals">
          <SectionHeader
            title={<span id="home-deals">{t.mp.home.todaysDeals}</span>}
            subtitle={t.mp.home.todaysDealsSub}
            badge={
              topPromo ? (
                <span className="badge-deal font-mono">{topPromo.code}</span>
              ) : (
                <span className="badge-deal">{t.mp.home.dealsBadge}</span>
              )
            }
            actionHref="/offers"
            actionLabel={t.mp.home.seeAllDeals}
            isRtl={isRtl}
          />
          <ProductRail
            label={t.mp.home.todaysDeals}
            items={sections.deals.slice(0, 8).map(({ product, categoryName, categoryNameAr }) => (
              <ProductCard
                key={product.id}
                product={product}
                categoryName={categoryName}
                categoryNameAr={categoryNameAr}
                dealCode={topPromo?.code}
              />
            ))}
          />
        </section>
      )}

      {/* ================================================================ */}
      {/* E. RECOMMENDED FOR YOU                                           */}
      {/* ================================================================ */}
      {sections.recommended.length > 0 && (
        <section aria-labelledby="home-recommended">
          <SectionHeader
            title={<span id="home-recommended">{t.mp.home.recommended}</span>}
            subtitle={t.mp.home.recommendedSub}
            actionHref="/products"
            actionLabel={t.home.viewAll}
            isRtl={isRtl}
          />
          <ProductRail
            label={t.mp.home.recommended}
            items={sections.recommended.slice(0, 8).map(({ product, categoryName, categoryNameAr }) => (
              <ProductCard
                key={product.id}
                product={product}
                categoryName={categoryName}
                categoryNameAr={categoryNameAr}
              />
            ))}
          />
        </section>
      )}

      {/* ================================================================ */}
      {/* F. NEW ARRIVALS                                                  */}
      {/* ================================================================ */}
      {sections.newArrivals.length > 0 && (
        <section aria-labelledby="home-new-arrivals">
          <SectionHeader
            title={<span id="home-new-arrivals">{t.mp.home.newArrivals}</span>}
            subtitle={t.mp.home.newArrivalsSub}
            actionHref="/products?sort=newest"
            actionLabel={t.mp.home.seeNewArrivals}
            isRtl={isRtl}
          />
          <ProductRail
            label={t.mp.home.newArrivals}
            items={sections.newArrivals.slice(0, 8).map(({ product, categoryName, categoryNameAr }) => (
              <ProductCard
                key={product.id}
                product={product}
                categoryName={categoryName}
                categoryNameAr={categoryNameAr}
              />
            ))}
          />
        </section>
      )}

      {/* Client-side genuine Recently Viewed Shelf */}
      <RecentlyViewedShelf />

      {/* ================================================================ */}
      {/* G. TRUST & MARKETPLACE SERVICE GUARANTEES                        */}
      {/* ================================================================ */}
      <Card as="section" className="p-4 sm:p-6">
        <SectionHeader
          title={<span id="home-trust">{t.mp.home.trustHeading}</span>}
          subtitle={t.footer.statusMono}
          isRtl={isRtl}
        />
        <Reveal className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {trustCards.map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-edge bg-raised/50 p-3.5"
            >
              <span
                aria-hidden="true"
                className="grid h-9 w-9 place-items-center rounded-lg border border-edge bg-card text-lg"
              >
                {item.icon}
              </span>
              <h3 className="mt-2.5 text-xs font-extrabold sm:text-sm">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">{item.desc}</p>
            </div>
          ))}
        </Reveal>
      </Card>
    </div>
  );
}
