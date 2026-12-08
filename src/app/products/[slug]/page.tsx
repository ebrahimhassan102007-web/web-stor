import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getComplementaryProducts,
  getProductBySlug,
  getRelatedProducts,
} from "@/lib/catalog";
import { formatCents } from "@/lib/money";
import { AddToCart } from "@/components/add-to-cart";
import { ProductCard } from "@/components/product-card";
import { ProductRail } from "@/components/ui/product-rail";
import { Stars } from "@/components/stars";
import { RecentlyViewedShelf, TrackProductView } from "@/components/shopper-lists";
import {
  AlertBanner,
  BreadcrumbNav,
  SectionHeader,
  getProductArtworkPath,
} from "@/components/ui/marketplace";
import { getI18n } from "@/lib/i18n/server";
import { fill, locDesc, locName } from "@/lib/i18n/dictionary";
import {
  absoluteSiteUrl,
  buildBreadcrumbStructuredData,
  buildProductStructuredData,
  canonicalMetadata,
  serializeJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Staged entrance for the product page: gallery → details → buy box. */
const pdpStep = (step: number) => ({ "--step": step }) as React.CSSProperties;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [found, { locale, t }] = await Promise.all([
    getProductBySlug(slug),
    getI18n(),
  ]);
  if (!found) return { title: t.meta.productNotFound };
  return {
    title: locName(found.product, locale),
    description: locDesc(found.product, locale),
    ...canonicalMetadata(`/products/${encodeURIComponent(found.product.slug)}`),
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [found, { locale, t }] = await Promise.all([
    getProductBySlug(slug),
    getI18n(),
  ]);
  if (!found) notFound();

  const { product, categoryName, categoryNameAr, categorySlug } = found;
  const [related, complementary] = await Promise.all([
    getRelatedProducts(product.categoryId, product.id, 4),
    getComplementaryProducts(product.categoryId, product.id, 3),
  ]);

  const isAr = locale === "ar";
  const inStock = product.stock > 0;
  const lowStock = product.stock > 0 && product.stock <= 5;
  const hasRealReviews = Number(product.rating) > 0 && product.reviewCount > 0;
  const localizedCategory = isAr && categoryNameAr ? categoryNameAr : categoryName;
  const artwork = getProductArtworkPath(product.slug);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const productUrl = absoluteSiteUrl(`/products/${encodeURIComponent(product.slug)}`);
  const artworkUrl = artwork ? absoluteSiteUrl(artwork) : null;
  const productStructuredData = buildProductStructuredData({
    name: locName(product, locale),
    description: locDesc(product, locale),
    category: localizedCategory,
    url: productUrl,
    imageUrl: artworkUrl,
  });
  const breadcrumbStructuredData = productUrl
    ? buildBreadcrumbStructuredData([
        { name: t.nav.home, url: absoluteSiteUrl("/")! },
        { name: t.nav.products, url: absoluteSiteUrl("/products")! },
        {
          name: localizedCategory,
          url: absoluteSiteUrl(`/products?category=${encodeURIComponent(categorySlug)}`)!,
        },
        { name: locName(product, locale), url: productUrl },
      ])
    : null;

  const deliveryRequirementLabel =
    product.inputType === "player-id"
      ? t.mp.card.reqPlayerId
      : product.inputType === "region"
        ? t.mp.card.reqRegion
        : product.inputType === "activation-email"
          ? t.mp.card.reqEmail
          : t.mp.card.reqInstant;

  return (
    <div className="shell py-3 sm:py-7 space-y-6 sm:space-y-10">
      {nonce && (
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(productStructuredData),
          }}
        />
      )}
      {nonce && breadcrumbStructuredData && (
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(breadcrumbStructuredData),
          }}
        />
      )}
      <TrackProductView
        item={{
          id: product.id,
          slug: product.slug,
          name: product.name,
          nameAr: product.nameAr,
          icon: product.icon,
          priceCents: product.priceCents,
          categoryName,
          categoryNameAr,
          stock: product.stock,
          rating: product.rating,
          reviewCount: product.reviewCount,
          inputType: product.inputType,
        }}
      />

      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.products, href: "/products" },
            { label: localizedCategory, href: `/products?category=${categorySlug}` },
            { label: locName(product, locale) },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        {/* ============================================================== */}
        {/* 3-COLUMN MARKETPLACE PRODUCT DETAIL LAYOUT                     */}
        {/* ============================================================== */}
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* COLUMN 1 (Start): Product Visual / Gallery */}
          <div className="hero-step lg:col-span-4 lg:sticky lg:top-28 space-y-3" style={pdpStep(0)}>
            <div className="mp-card overflow-hidden">
              <div className="product-art relative aspect-[4/3] w-full sm:aspect-square">
                {artwork ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={artwork}
                    alt={locName(product, locale)}
                    className="media-fade h-full w-full object-cover"
                  />
                ) : (
                  <span className="product-art-mark text-6xl sm:text-7xl" aria-hidden="true">
                    {product.icon}
                  </span>
                )}
                {product.featured && (
                  <span className="badge-deal absolute start-3 top-3">
                    {t.product.featured}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-edge bg-raised/50 px-3.5 py-2.5 text-xs text-muted">
                <span>⚡ {deliveryRequirementLabel}</span>
                <span className="hidden font-mono text-[0.68rem] sm:inline">{product.slug}</span>
              </div>
            </div>

            {/* Thumbnail / Format Strip */}
            <div className="grid grid-cols-3 gap-2 text-center text-[0.68rem]">
              <div className="mp-card p-2.5">
                <span aria-hidden="true" className="block text-base">🔒</span>
                <span className="mt-1 block font-semibold">{t.product.tileSecure}</span>
              </div>
              <div className="mp-card p-2.5">
                <span aria-hidden="true" className="block text-base">⚡</span>
                <span className="mt-1 block font-semibold">{t.product.tileInstant}</span>
              </div>
              <div className="mp-card p-2.5">
                <span aria-hidden="true" className="block text-base">📋</span>
                <span className="mt-1 block font-semibold">{t.product.tileOfficial}</span>
              </div>
            </div>
          </div>

          {/* COLUMN 2 (Center): Title, Rating, Description, Highlights, Specs */}
          <div className="hero-step min-w-0 lg:col-span-5 space-y-4" style={pdpStep(1)}>
            <div className="border-b border-edge pb-4">
              <Link
                href={`/products?category=${categorySlug}`}
                className="text-xs font-bold text-primary hover:underline"
              >
                {t.mp.pdp.visitStore} {localizedCategory}
              </Link>
              <h1 className="mt-1 text-xl font-extrabold leading-snug sm:text-2xl lg:text-3xl">
                {locName(product, locale)}
              </h1>

              {/* Honest Rating & Review Row */}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                {hasRealReviews ? (
                  <>
                    <span className="font-bold text-amber-500 tabular-nums">{product.rating}</span>
                    <Stars rating={Number(product.rating)} />
                    <a href="#customer-reviews" className="font-semibold text-primary hover:underline">
                      {fill(t.mp.card.reviewsCount, { count: product.reviewCount })}
                    </a>
                  </>
                ) : (
                  <span className="text-muted">{t.mp.card.noReviews}</span>
                )}
                <span className="text-edge">|</span>
                <span className="text-muted">{t.product.instantDelivery}</span>
              </div>
            </div>

            {/* Price + availability, stated once here so mobile readers see it
                before the buy box (which sits after the description below). */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge pb-4">
              <span className="text-2xl font-black tracking-tight tabular-nums sm:text-3xl">
                {formatCents(product.priceCents, locale)}
              </span>
              {inStock ? (
                <span className="badge-green">
                  {lowStock
                    ? fill(t.mp.card.lowStockCount, { count: product.stock })
                    : fill(t.product.codesAvailable, { count: product.stock })}
                </span>
              ) : (
                <span className="badge-neutral">{t.mp.card.previewUnavailable}</span>
              )}
            </div>

            {/* Product Description */}
            <div>
              <h2 className="text-sm font-extrabold">{t.seller.productDescription}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                {locDesc(product, locale)}
              </p>
            </div>

            {/* Digital Product Highlights */}
            <div className="mp-card bg-raised/40 p-4">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                {t.mp.pdp.highlightsTitle}
              </h2>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-muted">
                <li className="flex items-start gap-2">
                  <span aria-hidden="true" className="font-bold text-success">✓</span>
                  <span>{t.mp.pdp.highlight1}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span aria-hidden="true" className="font-bold text-success">✓</span>
                  <span>{t.mp.pdp.highlight2}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span aria-hidden="true" className="font-bold text-success">✓</span>
                  <span>{t.mp.pdp.highlight3}</span>
                </li>
              </ul>
            </div>
          </div>

          {/* COLUMN 3 (End): Sticky Amazon-Style Buy Box */}
          <aside className="enter-pop mp-card lg:sticky lg:top-28 lg:col-span-3 p-4 sm:p-5 space-y-4" style={pdpStep(2)}>
            <div>
              <p className="text-2xl font-black tracking-tight tabular-nums">
                {formatCents(product.priceCents, locale)}
              </p>
              <p className="mt-1 text-xs text-muted">⚡ {deliveryRequirementLabel}</p>
            </div>

            <div>
              <p
                className={`text-sm font-extrabold ${
                  lowStock ? "text-amber-500" : inStock ? "text-success" : "text-muted"
                }`}
              >
                {lowStock
                  ? fill(t.mp.card.lowStockCount, { count: product.stock })
                  : inStock
                    ? t.card.inStock
                    : t.mp.card.previewUnavailable}
              </p>
            </div>

            {/* Add to Cart + Safe Buy Now + Fulfillment Target Inputs */}
            <AddToCart
              productId={product.id}
              stock={product.stock}
              inputType={product.inputType}
              showBuyNow
            />
            <p className="text-[0.7rem] leading-relaxed text-muted">
              {t.mp.cart.serverPriceNote}
            </p>

            {/* Buy Box Merchant & Policy Metadata */}
            <dl className="space-y-2 border-t border-edge pt-3.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t.mp.pdp.shipsFrom}</dt>
                <dd className="font-semibold text-end">{t.mp.pdp.shipsFromVal}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t.mp.pdp.soldBy}</dt>
                <dd className="font-semibold text-end">
                  {product.sellerId ? t.card.verifiedSeller : t.card.officialStore}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t.mp.pdp.returnPolicy}</dt>
                <dd className="text-end">
                  <Link href="/policies/delivery-refunds" className="font-semibold text-primary hover:underline">
                    {t.mp.pdp.returnPolicyVal}
                  </Link>
                </dd>
              </div>
            </dl>

            {/* Honest Preview Notice (required by S-27) */}
            <div className="rounded-md border border-amber-500/30 bg-amber-500/[0.08] px-3 py-2.5 text-[0.7rem] leading-relaxed text-muted">
              <strong className="font-bold text-foreground">
                {isAr ? "معاينة فقط:" : "Preview only:"}
              </strong>{" "}
              {isAr
                ? "وضع إتمام الطلب الاستعراضي لا يسحب أموالاً حقيقية ولا يسلّم أكواداً إلا عند توفر رصيد ومخزون فعلي."
                : "Demo checkout records unpaid test orders without charging cards or delivering live codes."}
            </div>
          </aside>
        </div>
      </div>

      {/* ================================================================ */}
      {/* FREQUENTLY EXPLORED TOGETHER (Real Catalog Data)                 */}
      {/* ================================================================ */}
      {complementary.length > 0 && (
        <section aria-labelledby="pdp-together" className="mp-card p-4 sm:p-6">
          <SectionHeader
            title={<span id="pdp-together">{t.mp.pdp.frequentlyTogether}</span>}
            subtitle={t.mp.pdp.frequentlySub}
            isRtl={isAr}
          />
          <ProductRail
            label={t.mp.pdp.frequentlyTogether}
            items={complementary.map(({ product: comp, categoryName: cn, categoryNameAr: cna }) => (
              <ProductCard
                key={comp.id}
                product={comp}
                categoryName={cn}
                categoryNameAr={cna}
              />
            ))}
          />
        </section>
      )}

      {/* ================================================================ */}
      {/* PRODUCT SPECIFICATION & VAULT INFORMATION                        */}
      {/* ================================================================ */}
      <section aria-labelledby="pdp-specs" className="grid gap-6 lg:grid-cols-12">
        <div className="mp-card p-4 sm:p-6 lg:col-span-7">
          <h2 id="pdp-specs" className="mb-3 text-base font-extrabold sm:text-lg">
            {t.mp.pdp.techSpecsTitle}
          </h2>
          <dl className="divide-y divide-edge text-xs sm:text-sm">
            <div className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="font-semibold text-muted">{t.mp.pdp.soldBy}</dt>
              <dd className="col-span-2">
                {product.sellerId ? t.card.verifiedSeller : t.card.officialStore}
              </dd>
            </div>
            <div className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="font-semibold text-muted">{t.mp.catalog.department}</dt>
              <dd className="col-span-2">{localizedCategory}</dd>
            </div>
            <div className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="font-semibold text-muted">{t.mp.catalog.deliveryType}</dt>
              <dd className="col-span-2">{deliveryRequirementLabel}</dd>
            </div>
            <div className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="font-semibold text-muted">{t.mp.pdp.specEncryption}</dt>
              <dd className="col-span-2">{t.mp.pdp.specEncryptionVal}</dd>
            </div>
            <div className="grid grid-cols-3 gap-2 py-2.5">
              <dt className="font-semibold text-muted">{t.mp.pdp.specStatus}</dt>
              <dd className="col-span-2">
                {inStock
                  ? fill(t.mp.card.inStockCount, { count: product.stock })
                  : t.mp.card.previewUnavailable}
              </dd>
            </div>
          </dl>
        </div>

        {/* Honest Customer Review Summary (Zero Fake Reviews) */}
        <div id="customer-reviews" className="mp-card scroll-mt-28 p-4 sm:p-6 lg:col-span-5">
          <h2 className="mb-3 text-base font-extrabold sm:text-lg">
            {t.mp.pdp.reviewsSectionTitle}
          </h2>
          {hasRealReviews ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-3xl font-black tabular-nums text-amber-500">
                  {product.rating}
                </span>
                <div>
                  <Stars rating={Number(product.rating)} />
                  <p className="mt-0.5 text-xs text-muted">
                    {fill(t.mp.card.reviewsCount, { count: product.reviewCount })}
                  </p>
                </div>
              </div>
              <AlertBanner tone="info">{t.mp.pdp.reviewsHonestNote}</AlertBanner>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold">{t.mp.card.noReviews}</p>
              <AlertBanner tone="info">{t.mp.pdp.reviewsHonestNote}</AlertBanner>
            </div>
          )}
        </div>
      </section>

      {/* ================================================================ */}
      {/* RELATED PRODUCTS                                                 */}
      {/* ================================================================ */}
      {related.length > 0 && (
        <section aria-labelledby="pdp-related">
          <SectionHeader
            title={
              <span id="pdp-related">
                {fill(t.product.moreIn, { category: localizedCategory })}
              </span>
            }
            actionHref={`/products?category=${categorySlug}`}
            actionLabel={t.home.viewAll}
            isRtl={isAr}
          />
          <ProductRail
            label={fill(t.product.moreIn, { category: localizedCategory })}
            items={related.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                categoryName={categoryName}
                categoryNameAr={categoryNameAr}
              />
            ))}
          />
        </section>
      )}

      <RecentlyViewedShelf excludeSlug={product.slug} />
    </div>
  );
}
