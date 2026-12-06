"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { csrfFetch } from "@/lib/security/csrf-client";
import { formatCents } from "@/lib/money";
import { useCart } from "@/components/cart-provider";
import { useI18n } from "@/components/locale-provider";
import {
  addSavedProduct,
  removeSavedProduct,
  useSavedProducts,
} from "@/components/shopper-lists";
import { BreadcrumbNav, EmptyStateBox } from "@/components/ui/marketplace";
import { fill, locName, type RegionCode, REGION_CODES } from "@/lib/i18n/dictionary";

type CartLine = {
  id: number;
  productId: number;
  quantity: number;
  inputValue: string | null;
  lineTotalCents: number;
  /**
   * GET /api/cart returns `CartLine` from `@/lib/cart` — a FLAT shape. The
   * page used to read `line.product.*` (a nesting the API never produced),
   * which threw as soon as the cart had an item. Keep this mirror honest.
   */
  name: string;
  nameAr: string;
  slug: string;
  icon: string;
  unitPriceCents: number;
  stock: number;
  inputType: string;
};

type CartData = {
  items: CartLine[];
  itemCount: number;
  subtotalCents: number;
};

export default function CartPage() {
  const { refresh: refreshBadge } = useCart();
  const { locale, t } = useI18n();
  const savedItems = useSavedProducts();

  const [cart, setCart] = useState<CartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      const body = await res.json();
      if (body?.ok) setCart(body.data);
    } catch {
      setError(t.cart.errLoad);
    } finally {
      setLoading(false);
    }
  }, [t.cart.errLoad]);

  useEffect(() => {
    let active = true;
    fetch("/api/cart", { cache: "no-store" })
      .then((res) => res.json())
      .then((body) => {
        if (active && body?.ok) setCart(body.data);
      })
      .catch(() => {
        if (active) setError(t.cart.errLoad);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t.cart.errLoad]);

  async function setQuantity(lineId: number, quantity: number) {
    setBusyId(lineId);
    setError("");
    try {
      const res = await csrfFetch(`/api/cart/items/${lineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      });
      const body = await res.json();
      if (res.ok && body?.ok) {
        await load();
        await refreshBadge();
      } else {
        setError(body?.message || t.cart.errUpdate);
      }
    } catch {
      setError(t.cart.errNetwork);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveForLater(line: CartLine) {
    addSavedProduct({
      id: line.productId,
      slug: line.slug,
      name: line.name,
      nameAr: line.nameAr,
      icon: line.icon,
      priceCents: line.unitPriceCents,
      stock: line.stock,
      inputType: line.inputType,
    });
    await setQuantity(line.id, 0);
  }

  function formatInputBadge(inputType: string, value: string | null) {
    if (!value) return null;
    if (inputType === "player-id") {
      return (
        <span className="badge-neutral mt-1.5 font-mono">
          🎮 {t.cart.sentToPlayer} {value}
        </span>
      );
    }
    if (inputType === "region") {
      const isKnown = (REGION_CODES as readonly string[]).includes(value);
      const label = isKnown ? t.regions[value as RegionCode] : value.toUpperCase();
      return (
        <span className="badge-neutral mt-1.5">
          {t.cart.regionTag} {label}
        </span>
      );
    }
    return <span className="badge-neutral mt-1.5 font-mono">{value}</span>;
  }

  if (loading) {
    return (
      <div className="shell py-6 sm:py-8">
        <div className="skeleton mb-4 h-7 w-48" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="skeleton h-28 w-full" />
            <div className="skeleton h-28 w-full" />
          </div>
          <div className="skeleton h-64 w-full lg:col-span-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="shell py-5 sm:py-7 space-y-8">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: `${t.cart.title} ${t.cart.titleAccent}` },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
            {t.cart.title} <span className="text-primary">{t.cart.titleAccent}</span>
          </h1>
          {cart && cart.itemCount > 0 && (
            <span className="badge-neutral tabular-nums">
              {cart.itemCount === 1
                ? t.cart.itemsCountOne
                : fill(t.cart.itemsCount, { count: cart.itemCount })}
            </span>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2.5 text-xs font-semibold text-primary"
          >
            {error}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <EmptyStateBox
            icon="🛒"
            title={t.cart.emptyTitle}
            description={t.cart.emptyText}
            actionHref="/products"
            actionLabel={t.cart.browse}
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            {/* Cart Line Items Column */}
            <div className="mp-card divide-y divide-edge lg:col-span-8">
              <div className="hidden items-center justify-between bg-raised/50 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-muted sm:flex">
                <span>{t.nav.products}</span>
                <span>{t.mp.cart.lineTotal}</span>
              </div>

              {cart.items.map((line) => {
                const busy = busyId === line.id;
                const displayName = locName(line, locale);
                return (
                  <article
                    key={line.id}
                    className={`flex flex-col gap-3 p-4 transition-opacity sm:flex-row sm:items-start sm:justify-between sm:p-5 ${
                      busy ? "opacity-55" : ""
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <Link
                        href={`/products/${line.slug}`}
                        className="product-art h-16 w-16 shrink-0 rounded-lg border border-edge text-2xl sm:h-20 sm:w-20 sm:text-3xl"
                      >
                        <span className="product-art-mark" aria-hidden="true">
                          {line.icon}
                        </span>
                      </Link>

                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/products/${line.slug}`}
                          className="line-clamp-2 text-sm font-bold hover:text-primary sm:text-base"
                        >
                          {displayName}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">
                          {t.mp.cart.unitPrice}:{" "}
                          <span className="font-semibold text-foreground tabular-nums">
                            {formatCents(line.unitPriceCents, locale)}
                          </span>
                        </p>
                        {formatInputBadge(line.inputType, line.inputValue)}

                        {/* Quantity + Save for Later + Remove Action Row */}
                        <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
                          <div className="inline-flex items-center overflow-hidden rounded-lg border border-edge bg-raised">
                            <button
                              type="button"
                              aria-label={t.add.decrease}
                              disabled={busy}
                              onClick={() => void setQuantity(line.id, line.quantity - 1)}
                              className="h-8 w-8 font-bold text-muted transition hover:bg-hover hover:text-foreground"
                            >
                              −
                            </button>
                            <span className="w-8 text-center font-bold tabular-nums">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={t.add.increase}
                              disabled={busy || line.quantity >= line.stock}
                              onClick={() => void setQuantity(line.id, line.quantity + 1)}
                              className="h-8 w-8 font-bold text-muted transition hover:bg-hover hover:text-foreground disabled:opacity-40"
                            >
                              +
                            </button>
                          </div>

                          <span className="text-edge">|</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void setQuantity(line.id, 0)}
                            aria-label={fill(t.cart.remove, { name: displayName })}
                            className="font-semibold text-muted hover:text-primary"
                          >
                            {locale === "ar" ? "حذف" : "Delete"}
                          </button>

                          <span className="text-edge">|</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveForLater(line)}
                            className="font-semibold text-muted hover:text-primary"
                          >
                            {t.mp.cart.saveForLater}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-edge pt-2.5 sm:block sm:border-0 sm:pt-0 sm:text-end">
                      <span className="text-xs text-muted sm:hidden">{t.mp.cart.lineTotal}</span>
                      <p className="text-base font-black tabular-nums sm:text-lg">
                        {formatCents(line.lineTotalCents, locale)}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Sticky Server-Computed Order Summary Sidebar */}
            <aside className="mp-card p-5 lg:sticky lg:top-28 lg:col-span-4 space-y-4">
              <h2 className="border-b border-edge pb-2.5 text-base font-extrabold">
                {t.cart.summary}
              </h2>

              <dl className="space-y-2.5 text-xs sm:text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">
                    {t.cart.subtotal} ({cart.itemCount})
                  </dt>
                  <dd className="font-bold tabular-nums">
                    {formatCents(cart.subtotalCents, locale)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{t.cart.delivery}</dt>
                  <dd className="font-semibold text-success">{t.cart.instantFree}</dd>
                </div>
                <div className="flex justify-between border-t border-edge pt-3 text-base font-black">
                  <dt>{t.cart.total}</dt>
                  <dd className="tabular-nums text-primary">
                    {formatCents(cart.subtotalCents, locale)}
                  </dd>
                </div>
              </dl>

              <Link href="/checkout" className="btn-primary min-h-11 w-full py-2.5 text-sm">
                {t.cart.checkoutBtn}
              </Link>
              <Link href="/products" className="btn-secondary min-h-10 w-full py-2 text-xs">
                {t.cart.continueShopping}
              </Link>

              <div className="rounded-md border border-edge bg-raised/50 p-3 text-[0.7rem] leading-relaxed text-muted space-y-1">
                <p>🔒 {t.mp.cart.serverPriceNote}</p>
                <p>{t.cart.note}</p>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Saved for Later / Wishlist Shelf */}
      {savedItems.length > 0 && (
        <section aria-labelledby="saved-for-later" className="mp-card p-4 sm:p-6">
          <h2 id="saved-for-later" className="mb-3 border-b border-edge pb-2.5 text-base font-extrabold">
            {fill(t.mp.cart.savedForLaterTitle, { count: savedItems.length })}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {savedItems.map((item) => (
              <div
                key={item.slug}
                className="flex flex-col justify-between rounded-lg border border-edge bg-raised/40 p-3"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-edge bg-card text-xl"
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <Link
                      href={`/products/${item.slug}`}
                      className="line-clamp-2 text-xs font-bold hover:text-primary"
                    >
                      {locName(item, locale)}
                    </Link>
                    <p className="mt-1 text-sm font-black tabular-nums">
                      {formatCents(item.priceCents, locale)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 border-t border-edge/60 pt-2.5">
                  <Link
                    href={`/products/${item.slug}`}
                    className="btn-secondary flex-1 py-1.5 text-xs"
                  >
                    {t.mp.cart.moveToCart}
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeSavedProduct(item.slug)}
                    className="px-2 py-1 text-xs font-semibold text-muted hover:text-primary"
                  >
                    {t.mp.cart.removeSaved}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
