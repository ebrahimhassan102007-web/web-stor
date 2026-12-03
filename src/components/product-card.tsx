"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Product } from "@/lib/db/schema";
import { formatCents } from "@/lib/money";
import { fill, locDesc, locName } from "@/lib/i18n/dictionary";
import { AddToCartButton } from "./add-to-cart";
import { useCart } from "./cart-provider";
import { useI18n } from "./locale-provider";
import { csrfFetch } from "@/lib/security/csrf-client";
import {
  toggleCompareProduct,
  toggleSavedProduct,
  useCompareProducts,
  useSavedProducts,
  type StoredProductItem,
} from "./shopper-lists";
import { Stars } from "./stars";
import { getProductArtworkPath } from "./ui/marketplace";

export function ProductCard({
  product,
  categoryName,
  categoryNameAr,
  dealCode,
  layout = "grid",
}: {
  product: Product;
  categoryName?: string;
  categoryNameAr?: string;
  /** Optional real active promo code passed from server (never fabricated). */
  dealCode?: string;
  layout?: "grid" | "list";
}) {
  const { locale, t } = useI18n();
  const { refresh } = useCart();
  const savedItems = useSavedProducts();
  const compareItems = useCompareProducts();

  const [quickOpen, setQuickOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [quickErr, setQuickErr] = useState<string | null>(null);

  const inStock = product.stock > 0;
  const lowStock = product.stock > 0 && product.stock <= 5;
  const hasRealReviews = Number(product.rating) > 0 && product.reviewCount > 0;
  const localizedCategory =
    locale === "ar" && categoryNameAr ? categoryNameAr : categoryName;
  const artwork = getProductArtworkPath(product.slug);

  const isSaved = savedItems.some((i) => i.slug === product.slug);
  const isCompared = compareItems.some((i) => i.slug === product.slug);

  const storedItem: StoredProductItem = {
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
  };

  const deliveryLabel =
    product.inputType === "player-id"
      ? `🎮 ${t.mp.card.reqPlayerId}`
      : product.inputType === "region"
        ? `🌍 ${t.mp.card.reqRegion}`
        : product.inputType === "activation-email"
          ? `✉️ ${t.mp.card.reqEmail}`
          : `⚡ ${t.mp.card.reqInstant}`;

  useEffect(() => {
    if (!quickOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickOpen(false);
    };
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [quickOpen]);

  async function handleQuickAdd() {
    if (!inStock) return;
    if (product.inputType !== "none") {
      setQuickOpen(true);
      return;
    }
    setAdding(true);
    setQuickErr(null);
    try {
      const res = await csrfFetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
      });
      const body = await res.json().catch(() => null);
      setAdding(false);
      if (!res.ok || !body?.ok) {
        setQuickErr(t.add.errAdd);
        return;
      }
      await refresh();
      setJustAdded(true);
      window.setTimeout(() => setJustAdded(false), 1400);
    } catch {
      setAdding(false);
      setQuickErr(t.add.errNetwork);
    }
  }

  const quickViewModal =
    quickOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={locName(product, locale)}
          >
            <div
              aria-hidden="true"
              onClick={() => setQuickOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            />
            <div className="mp-card enter-pop relative z-10 max-h-[90dvh] w-full max-w-2xl overflow-y-auto p-4 text-foreground shadow-2xl sm:p-6">
              <div className="flex items-start justify-between gap-3 border-b border-edge pb-3">
                <div className="min-w-0">
                  {localizedCategory && (
                    <p className="text-xs font-bold text-primary">{localizedCategory}</p>
                  )}
                  <h3 className="mt-0.5 text-base font-extrabold sm:text-lg">
                    {locName(product, locale)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickOpen(false)}
                  aria-label={t.mp.card.closeQuickView}
                  className="tap rounded-md border border-edge px-2.5 text-sm font-bold text-muted hover:text-foreground"
                >
                  ✕
                </button>
              </div>

              <div className="mt-4 grid gap-5 sm:grid-cols-12">
                <div className="product-art relative aspect-square rounded-lg border border-edge sm:col-span-5">
                  {artwork ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={artwork}
                      alt={locName(product, locale)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="product-art-mark text-5xl" aria-hidden="true">
                      {product.icon}
                    </span>
                  )}
                </div>

                <div className="flex flex-col justify-between sm:col-span-7">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {hasRealReviews ? (
                        <>
                          <Stars rating={Number(product.rating)} />
                          <span className="font-bold tabular-nums">{product.rating}</span>
                          <span className="text-muted">
                            ({fill(t.mp.card.reviewsCount, { count: product.reviewCount })})
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">{t.mp.card.noReviews}</span>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-baseline gap-2">
                      <span className="text-2xl font-black tabular-nums">
                        {formatCents(product.priceCents, locale)}
                      </span>
                      <span className={inStock ? "badge-green" : "badge-neutral"}>
                        {lowStock
                          ? fill(t.mp.card.lowStockCount, { count: product.stock })
                          : inStock
                            ? fill(t.mp.card.inStockCount, { count: product.stock })
                            : t.mp.card.previewUnavailable}
                      </span>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-muted sm:text-sm">
                      {locDesc(product, locale)}
                    </p>

                    <div className="mt-3 rounded-md border border-edge bg-raised/60 px-3 py-2 text-xs text-muted">
                      {deliveryLabel}
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 border-t border-edge pt-3">
                    <AddToCartButton
                      productId={product.id}
                      stock={product.stock}
                      inputType={product.inputType}
                    />
                    <Link
                      href={`/products/${product.slug}`}
                      onClick={() => setQuickOpen(false)}
                      className="btn-secondary w-full py-2 text-xs"
                    >
                      {t.mp.card.goToFullPage} →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  if (layout === "list") {
    return (
      <>
        <article className="mp-card lift group flex flex-col gap-3 p-3 sm:flex-row sm:items-stretch sm:gap-4 sm:p-4">
          <Link
            href={`/products/${product.slug}`}
            className="product-art relative h-36 w-full shrink-0 overflow-hidden rounded-md border border-edge sm:h-auto sm:w-44"
          >
            {artwork ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={artwork}
                alt={locName(product, locale)}
                loading="lazy"
                className="card-media-zoom h-full w-full object-cover"
              />
            ) : (
              <span className="product-art-mark text-4xl" aria-hidden="true">
                {product.icon}
              </span>
            )}
            {product.featured && (
              <span className="badge-deal absolute start-2 top-2 z-10">
                {dealCode ? `${t.mp.card.promoEligible}: ${dealCode}` : t.mp.card.featuredOffer}
              </span>
            )}
            {!inStock && (
              <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-black/60 py-1 text-center text-[0.62rem] font-extrabold uppercase tracking-wider text-white backdrop-blur-xs">
                {t.card.previewOnly}
              </span>
            )}
          </Link>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted">
                {localizedCategory && <span className="font-semibold text-primary">{localizedCategory}</span>}
                <span>·</span>
                <span>{deliveryLabel}</span>
              </div>
              <Link href={`/products/${product.slug}`} className="mt-0.5 block">
                <h3 className="text-sm font-bold leading-snug group-hover:text-primary sm:text-base">
                  {locName(product, locale)}
                </h3>
              </Link>
              <div className="mt-1 flex items-center gap-1.5 text-xs">
                {hasRealReviews ? (
                  <>
                    <Stars rating={Number(product.rating)} />
                    <span className="font-semibold tabular-nums">{product.rating}</span>
                    <span className="text-muted">({product.reviewCount})</span>
                  </>
                ) : (
                  <span className="text-muted">{t.mp.card.noReviews}</span>
                )}
              </div>
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
                {locDesc(product, locale)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => setQuickOpen(true)}
                className="font-semibold text-muted hover:text-primary"
              >
                👁 {t.mp.card.quickView}
              </button>
              <span className="text-edge">|</span>
              <button
                type="button"
                onClick={() => toggleSavedProduct(storedItem)}
                className={`font-semibold ${isSaved ? "text-primary" : "text-muted hover:text-foreground"}`}
              >
                <span className={`heart-glyph ${isSaved ? "heart-pop" : ""}`} aria-hidden="true">
                  {isSaved ? "♥" : "♡"}
                </span>{" "}
                {isSaved ? t.mp.card.savedItem : t.mp.card.saveItem}
              </button>
              <span className="text-edge">|</span>
              <button
                type="button"
                onClick={() => toggleCompareProduct(storedItem)}
                className={`font-semibold ${isCompared ? "text-primary" : "text-muted hover:text-foreground"}`}
              >
                ⚖ {t.mp.card.compare}
              </button>
            </div>
          </div>

          <div className="flex shrink-0 flex-col justify-between gap-2 border-t border-edge pt-2.5 sm:w-44 sm:border-s sm:border-t-0 sm:ps-4 sm:pt-0">
            <div>
              <p className="text-xl font-black tabular-nums">
                {formatCents(product.priceCents, locale)}
              </p>
              <p
                className={`mt-1 text-xs font-semibold ${
                  lowStock ? "text-amber-500" : inStock ? "text-success" : "text-muted"
                }`}
              >
                {lowStock
                  ? fill(t.mp.card.lowStockCount, { count: product.stock })
                  : inStock
                    ? t.card.inStock
                    : t.card.previewOnly}
              </p>
            </div>

            {inStock ? (
              <button
                type="button"
                disabled={adding}
                onClick={handleQuickAdd}
                className={`btn-primary relative min-h-9 w-full px-3 py-1.5 text-xs ${
                  justAdded ? "add-success" : ""
                }`}
              >
                {adding && <span className="btn-spinner" aria-hidden="true" />}
                {justAdded
                  ? t.add.added
                  : adding
                    ? t.add.adding
                    : product.inputType === "none"
                      ? t.add.addToCart
                      : t.mp.card.configureToBuy}
                {justAdded && (
                  <span className="add-fly" aria-hidden="true">
                    +1
                  </span>
                )}
              </button>
            ) : (
              <Link
                href={`/products/${product.slug}`}
                className="btn-secondary min-h-9 w-full px-3 py-1.5 text-xs"
              >
                {locale === "ar" ? "عرض التفاصيل" : "View details"}
              </Link>
            )}
          </div>
        </article>
        {quickViewModal}
      </>
    );
  }

  return (
    <>
      <article className="mp-card lift group relative flex h-full flex-col overflow-hidden">
        {/* Visual Media Header */}
        <div className="relative">
          <Link
            href={`/products/${product.slug}`}
            className="product-art relative block aspect-[4/3] w-full overflow-hidden border-b border-edge sm:aspect-[16/11]"
          >
            {artwork ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={artwork}
                alt={locName(product, locale)}
                loading="lazy"
                className="card-media-zoom h-full w-full object-cover"
              />
            ) : (
              <span className="product-art-mark text-3xl sm:text-4xl" aria-hidden="true">
                {product.icon}
              </span>
            )}
          </Link>

          {/* Top-Start Deal / Featured Badge (only when truthful) */}
          {product.featured && (
            <span className="badge-deal pointer-events-none absolute start-2 top-2 z-10">
              {dealCode ? `${dealCode}` : t.mp.card.featuredOffer}
            </span>
          )}

          {/* Top-End Save + Quick View Action Buttons */}
          <div className="absolute end-2 top-2 z-10 flex items-center gap-1">
            <button
              type="button"
              onClick={() => toggleSavedProduct(storedItem)}
              aria-label={isSaved ? t.mp.card.savedItem : t.mp.card.saveItem}
              aria-pressed={isSaved}
              className={`grid h-7 w-7 place-items-center rounded-full border text-xs shadow-xs transition sm:h-8 sm:w-8 ${
                isSaved
                  ? "border-primary bg-primary text-white"
                  : "border-edge bg-card/90 text-foreground hover:border-primary hover:text-primary"
              }`}
            >
              <span className={`heart-glyph ${isSaved ? "heart-pop" : ""}`} aria-hidden="true">
                {isSaved ? "♥" : "♡"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              aria-label={t.mp.card.quickView}
              title={t.mp.card.quickView}
              className="hidden h-8 w-8 place-items-center rounded-full border border-edge bg-card/90 text-xs text-foreground shadow-xs transition hover:border-primary hover:text-primary sm:grid"
            >
              👁
            </button>
          </div>

          {/* Availability is stated on the artwork too, so an unbuyable listing
              never looks like a buyable one at a glance. */}
          {!inStock && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-black/60 py-1 text-center text-[0.62rem] font-extrabold uppercase tracking-wider text-white backdrop-blur-xs">
              {t.card.previewOnly}
            </span>
          )}
        </div>

        {/* Dense Commerce Card Body */}
        <div className="flex flex-1 flex-col justify-between p-2 sm:p-3.5">
          <div>
            {/* Category + Compare */}
            <div className="flex items-center justify-between gap-1 text-[0.66rem] text-muted sm:text-[0.7rem]">
              <span className="truncate font-semibold">{localizedCategory ?? "E-Vora"}</span>
              <button
                type="button"
                onClick={() => toggleCompareProduct(storedItem)}
                aria-pressed={isCompared}
                aria-label={t.mp.card.compare}
                className={`shrink-0 rounded px-1 py-0.5 font-semibold transition ${
                  isCompared ? "bg-primary/12 text-primary" : "hover:text-foreground"
                }`}
              >
                ⚖
              </button>
            </div>

            {/* Product Name */}
            <Link href={`/products/${product.slug}`} className="mt-0.5 block">
              <h3 className="line-clamp-2 min-h-[2.1rem] text-[0.78rem] font-bold leading-snug text-foreground transition-colors group-hover:text-primary sm:min-h-[2.6rem] sm:text-sm">
                {locName(product, locale)}
              </h3>
            </Link>

            {/* Honest Rating & Review Count */}
            <div className="mt-1 flex flex-wrap items-center gap-1 text-[0.68rem] sm:text-xs">
              {hasRealReviews ? (
                <>
                  <Stars rating={Number(product.rating)} />
                  <span className="font-semibold tabular-nums text-muted">
                    ({product.reviewCount})
                  </span>
                </>
              ) : (
                <span className="text-[0.68rem] text-muted">{t.mp.card.noReviews}</span>
              )}
            </div>

            {/* Price + Stock Status */}
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1">
              <span className="text-[0.95rem] font-black tracking-tight tabular-nums sm:text-lg">
                {formatCents(product.priceCents, locale)}
              </span>
              <span
                className={`text-[0.65rem] font-bold sm:text-[0.7rem] ${
                  lowStock ? "text-amber-500" : inStock ? "text-success" : "text-muted"
                }`}
              >
                {lowStock
                  ? fill(t.mp.card.lowStockCount, { count: product.stock })
                  : inStock
                    ? t.card.inStock
                    : t.card.previewOnly}
              </span>
            </div>

            {/* Honest Delivery Requirement Pill */}
            <p className="mt-1 truncate text-[0.65rem] text-muted sm:text-[0.7rem]">
              {deliveryLabel}
            </p>
          </div>

          {/* Primary Card CTA */}
          <div className="mt-2.5 pt-2 border-t border-edge/70">
            {quickErr && (
              <p role="alert" className="mb-1.5 text-[0.65rem] text-primary">
                {quickErr}
              </p>
            )}
            {inStock ? (
              <button
                type="button"
                disabled={adding}
                onClick={handleQuickAdd}
                className={`btn-primary relative min-h-8 w-full px-2 py-1.5 text-[0.7rem] sm:min-h-9 sm:px-2.5 sm:text-xs ${
                  justAdded ? "add-success" : ""
                }`}
              >
                {adding && <span className="btn-spinner" aria-hidden="true" />}
                {justAdded
                  ? t.add.added
                  : adding
                    ? t.add.adding
                    : product.inputType === "none"
                      ? t.add.addToCart
                      : t.mp.card.configureToBuy}
                {justAdded && (
                  <span className="add-fly" aria-hidden="true">
                    +1
                  </span>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  href={`/products/${product.slug}`}
                  className="btn-secondary min-h-8 flex-1 px-2 py-1.5 text-[0.7rem] sm:min-h-9 sm:text-xs"
                >
                  {locale === "ar" ? "التفاصيل" : "Details"}
                </Link>
                <button
                  type="button"
                  onClick={() => setQuickOpen(true)}
                  aria-label={t.mp.card.quickView}
                  className="btn-icon h-9 w-9 shrink-0 text-xs sm:hidden"
                >
                  👁
                </button>
              </div>
            )}
          </div>
        </div>
      </article>
      {quickViewModal}
    </>
  );
}
