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
import { fill, locDesc, locName } from "@/lib/i18n/dictionary";
import { formatCents } from "@/lib/money";

export const dynamic = "force-dynamic";

/**
 * Hero entrance step. The CSS (`@keyframes evora-hero-in`) turns the index into
 * a 90ms offset, so the badge → title → subtitle → CTAs → visual sequence costs
 * one attribute per element and no JavaScript.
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
  const spotlightCards = sections.deals.slice(0, 3);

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
        <div className="relative z-10 grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="min-w-0 lg:col-span-7">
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
              <Link href="/offers" className="btn-buy min-h-10 px-4 py-2 text-xs sm:text-sm">
                <span aria-hidden="true">🔥</span>
                <span>{t.mp.home.heroSecondaryCta}</span>
              </Link>
              <Link
                href="/seller"
                className="hidden min-h-10 items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/15 sm:inline-flex sm:text-sm"
              >
                <span aria-hidden="true">🏪</span>
                <span>{t.mp.home.heroSellCta}</span>
              </Link>
            </div>

            {/* Quick Category Pills — desktop only; phones get the swipeable
                Categories rail below instead of a second copy here. */}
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

          {/* Right Spotlight Offer Cards inside Compact Hero */}
          <div
            tabIndex={0}
            className="hero-step rail-track -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-3 sm:overflow-x-visible sm:px-0 lg:col-span-5 lg:grid-cols-1"
            style={heroStep(5)}
          >
            {spotlightCards.map(({ product, categoryName, categoryNameAr }) => (
              <Link
                key={product.id}
                href={`/products/${product.slug}`}
                className="group flex w-[78%] min-w-0 shrink-0 snap-start items-center justify-between gap-3 rounded-lg border border-white/15 bg-white/[0.07] p-2.5 text-white transition hover:border-amber-400/50 hover:bg-white/[0.12] sm:w-auto sm:shrink"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/15 bg-slate-900/70 text-xl"
                  >
                    {product.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[0.65rem] font-semibold text-amber-300">
                      {locale === "ar" ? categoryNameAr : categoryName}
                    </p>
                    <p className="truncate text-xs font-bold text-white group-hover:text-amber-200 sm:text-sm">
                      {locName(product, locale)}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <span className="block text-sm font-black tabular-nums text-white">
                    {formatCents(product.priceCents, locale)}
                  </span>
                  <span className="block text-[0.65rem] text-slate-300">
                    {product.stock > 0 ? t.card.inStock : t.card.previewOnly}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* A2. TOP-LEVEL DEPARTMENTS (Digital Store / Wallet / Products)    */}
      {/* ================================================================ */}
      <section aria-labelledby="home-departments">
        <SectionHeader
          title={<span id="home-departments">{t.mp.home.departmentsTitle}</span>}
          subtitle={t.mp.home.departmentsSubtitle}
          actionHref="/products"
          actionLabel={t.home.viewAll}
          isRtl={isRtl}
        />
        <Reveal>
          <ul className="grid gap-3 sm:grid-cols-3">
            {[
              {
                key: "digital",
                icon: "🎮",
                title: t.mp.home.departmentsDigitalTitle,
                desc: t.mp.home.departmentsDigitalDesc,
                href: "/products",
              },
              {
                key: "wallet",
                icon: "👛",
                title: t.mp.home.departmentsWalletTitle,
                desc: t.mp.home.departmentsWalletDesc,
                href: "/account/wallet",
              },
              {
                key: "products",
                icon: "📦",
                title: t.mp.home.departmentsProductsTitle,
                desc: t.mp.home.departmentsProductsDesc,
                href: "/products",
              },
            ].map((dept) => (
              <li key={dept.key} className="min-w-0">
                <Link
                  href={dept.href}
                  data-testid={`department-${dept.key}`}
                  className="mp-card lift group flex h-full min-w-0 flex-col justify-between p-4"
                >
                  <div>
                    <span
                      aria-hidden="true"
                      className="grid h-11 w-11 place-items-center rounded-lg border border-edge bg-raised text-xl transition-transform duration-[var(--dur-card)] ease-[var(--ease-luxe)] group-hover:scale-105 group-active:scale-95 sm:h-12 sm:w-12 sm:text-2xl"
                    >
                      {dept.icon}
                    </span>
                    <h3 className="mt-3 text-sm font-extrabold group-hover:text-primary sm:text-base">
                      {dept.title}
                    </h3>
                    <p className="mt-1 text-[0.7rem] leading-relaxed text-muted sm:text-xs">
                      {dept.desc}
                    </p>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                    <span>{t.mp.home.departmentsCta}</span>
                    <span aria-hidden="true">{isRtl ? "←" : "→"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Reveal>
      </section>

      {/* ================================================================ */}
      {/* B. CATEGORIES GRID                                               */}
      {/* ================================================================ */}
      <section aria-labelledby="home-categories">
        <SectionHeader
          title={<span id="home-categories">{t.mp.home.categoriesTitle}</span>}
          subtitle={t.mp.home.categoriesSub}
          actionHref="/products"
          actionLabel={t.home.viewAll}
          isRtl={isRtl}
        />
        <Reveal>
        <ul tabIndex={0} className="rail-track -mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1.5 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-x-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
          {categories.map((cat) => (
            <li
              key={cat.id}
              className="w-[58%] min-w-0 max-w-[15rem] shrink-0 snap-start sm:w-auto sm:max-w-none"
            >
            <Link
              href={`/products?category=${cat.slug}`}
              className="mp-card lift group flex h-full min-w-0 flex-col justify-between p-3 sm:p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    aria-hidden="true"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-edge bg-raised text-xl transition-transform duration-[var(--dur-card)] ease-[var(--ease-luxe)] group-hover:scale-105 group-active:scale-95 sm:h-11 sm:w-11 sm:text-2xl"
                  >
                    {cat.icon}
                  </span>
                  <span className="badge-neutral tabular-nums">
                    {fill(t.home.productsCount, { count: cat.productCount })}
                  </span>
                </div>
                <h3 className="mt-3 truncate text-sm font-extrabold group-hover:text-primary sm:text-base">
                  {locName(cat, locale)}
                </h3>
                <p className="mt-1 line-clamp-2 text-[0.7rem] leading-relaxed text-muted sm:text-xs">
                  {locDesc(cat, locale)}
                </p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                <span>{locale === "ar" ? "تسوّق الآن" : "Shop now"}</span>
                <span aria-hidden="true">{isRtl ? "←" : "→"}</span>
              </span>
            </Link>
            </li>
          ))}
        </ul>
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
