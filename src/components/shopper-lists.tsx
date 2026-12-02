"use client";

import Link from "next/link";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { formatCents } from "@/lib/money";
import { useI18n } from "./locale-provider";
import { fill, locName } from "@/lib/i18n/dictionary";

/**
 * Genuine client-side browsing memory (Requirement 16 — Medium priority):
 *  - Recently Viewed products (`evora_recently_viewed`)
 *  - Saved Wishlist / Save for Later (`evora_saved_items`)
 *  - Product Comparison tray (`evora_compare_items`, max 4)
 *
 * Uses `useSyncExternalStore` so SSR always renders cleanly without hydration
 * mismatch, and stores public product display metadata only (never prices used
 * for checkout — checkout always reads server DB prices).
 */

export type StoredProductItem = {
  id: number;
  slug: string;
  name: string;
  nameAr: string;
  icon: string;
  priceCents: number;
  categoryName?: string;
  categoryNameAr?: string;
  stock: number;
  rating?: string;
  reviewCount?: number;
  inputType?: string;
};

const RECENT_KEY = "evora_recently_viewed_v1";
const SAVED_KEY = "evora_saved_items_v1";
const COMPARE_KEY = "evora_compare_items_v1";
const CHANGE_EVENT = "evora:lists-changed";

const EMPTY_LIST: StoredProductItem[] = [];
const cache = new Map<string, { raw: string | null; parsed: StoredProductItem[] }>();

function readList(key: string): StoredProductItem[] {
  if (typeof window === "undefined") return EMPTY_LIST;
  try {
    const raw = window.localStorage.getItem(key);
    const cached = cache.get(key);
    if (cached && cached.raw === raw) return cached.parsed;
    if (!raw) {
      cache.set(key, { raw: null, parsed: EMPTY_LIST });
      return EMPTY_LIST;
    }
    const parsed = JSON.parse(raw);
    const valid = Array.isArray(parsed)
      ? (parsed.filter(
          (item) =>
            item &&
            typeof item.slug === "string" &&
            typeof item.name === "string" &&
            typeof item.priceCents === "number",
        ) as StoredProductItem[])
      : EMPTY_LIST;
    cache.set(key, { raw, parsed: valid });
    return valid;
  } catch {
    return EMPTY_LIST;
  }
}

function writeList(key: string, items: StoredProductItem[]) {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(items);
    window.localStorage.setItem(key, raw);
    cache.set(key, { raw, parsed: items });
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // Ignore storage quota / private mode restrictions.
  }
}

function subscribe(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(CHANGE_EVENT, handler);
  };
}

export function useStoredProductList(key: string) {
  return useSyncExternalStore(
    subscribe,
    () => readList(key),
    () => EMPTY_LIST,
  );
}

export function recordRecentlyViewed(item: StoredProductItem) {
  const current = readList(RECENT_KEY).filter((x) => x.slug !== item.slug);
  writeList(RECENT_KEY, [item, ...current].slice(0, 8));
}

export function clearRecentlyViewed() {
  writeList(RECENT_KEY, []);
}

export function toggleSavedProduct(item: StoredProductItem): boolean {
  const current = readList(SAVED_KEY);
  const exists = current.some((x) => x.slug === item.slug);
  const next = exists
    ? current.filter((x) => x.slug !== item.slug)
    : [item, ...current].slice(0, 24);
  writeList(SAVED_KEY, next);
  return !exists;
}

export function addSavedProduct(item: StoredProductItem) {
  const current = readList(SAVED_KEY).filter((x) => x.slug !== item.slug);
  writeList(SAVED_KEY, [item, ...current].slice(0, 24));
}

export function removeSavedProduct(slug: string) {
  const current = readList(SAVED_KEY).filter((x) => x.slug !== slug);
  writeList(SAVED_KEY, current);
}

export function toggleCompareProduct(item: StoredProductItem): boolean {
  const current = readList(COMPARE_KEY);
  const exists = current.some((x) => x.slug === item.slug);
  const next = exists
    ? current.filter((x) => x.slug !== item.slug)
    : [...current, item].slice(-4);
  writeList(COMPARE_KEY, next);
  return !exists;
}

export function clearCompareProducts() {
  writeList(COMPARE_KEY, []);
}

export function useRecentlyViewed() {
  return useStoredProductList(RECENT_KEY);
}

export function useSavedProducts() {
  return useStoredProductList(SAVED_KEY);
}

export function useCompareProducts() {
  return useStoredProductList(COMPARE_KEY);
}

/** Invisible tracker placed on Product Detail pages to record visits. */
export function TrackProductView({ item }: { item: StoredProductItem }) {
  useEffect(() => {
    recordRecentlyViewed(item);
  }, [item]);
  return null;
}

/** Renders the user's genuine Recently Viewed shelf when non-empty. */
export function RecentlyViewedShelf({ excludeSlug }: { excludeSlug?: string }) {
  const items = useRecentlyViewed().filter((item) => item.slug !== excludeSlug);
  const { locale, t } = useI18n();
  const handleClear = useCallback(() => clearRecentlyViewed(), []);

  if (items.length === 0) return null;

  return (
    <section className="mt-10" aria-label={t.mp.home.recentlyViewed}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b border-edge pb-2">
        <div>
          <h2 className="text-base font-extrabold sm:text-lg">{t.mp.home.recentlyViewed}</h2>
          <p className="text-xs text-muted">{t.mp.home.recentlyViewedSub}</p>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="text-xs font-semibold text-muted hover:text-primary"
        >
          {t.mp.home.clearRecent}
        </button>
      </div>
      <ul tabIndex={0} className="rail-track -mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1.5 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-4 sm:gap-3 sm:overflow-x-visible sm:px-0 sm:pb-0 lg:grid-cols-6">
        {items.slice(0, 6).map((item) => (
          <li key={item.slug} className="w-[46%] min-w-0 max-w-[11.5rem] shrink-0 snap-start sm:w-auto sm:max-w-none">
          <Link
            href={`/products/${item.slug}`}
            className="mp-card lift group flex h-full flex-col justify-between p-2.5"
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-edge bg-raised text-lg"
              >
                {item.icon}
              </span>
              <span className="line-clamp-2 text-xs font-semibold leading-snug group-hover:text-primary">
                {locName(item, locale)}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-edge/60 pt-1.5">
              <span className="text-xs font-extrabold tabular-nums">
                {formatCents(item.priceCents, locale)}
              </span>
              <span className="text-[0.65rem] font-semibold text-primary">
                {locale === "ar" ? "عرض" : "View"}
              </span>
            </div>
          </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Floating/inline comparison tray on `/products` when >= 1 item is selected. */
export function CompareProductsTray() {
  const items = useCompareProducts();
  const { locale, t } = useI18n();

  if (items.length === 0) return null;

  return (
    <section
      aria-label={fill(t.mp.catalog.compareBarTitle, { count: items.length })}
      className="mp-card mb-5 border-primary/35 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-2.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wide sm:text-sm">
          ⚖️ {fill(t.mp.catalog.compareBarTitle, { count: items.length })}
        </h2>
        <button
          type="button"
          onClick={() => clearCompareProducts()}
          className="text-xs font-semibold text-primary hover:underline"
        >
          {t.mp.catalog.compareClear}
        </button>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <div key={item.slug} className="flex flex-col justify-between rounded-md border border-edge bg-raised/50 p-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <Link href={`/products/${item.slug}`} className="font-bold hover:text-primary line-clamp-2">
                <span aria-hidden="true" className="me-1">{item.icon}</span>
                {locName(item, locale)}
              </Link>
              <button
                type="button"
                aria-label={fill(t.cart.remove, { name: locName(item, locale) })}
                onClick={() => toggleCompareProduct(item)}
                className="text-muted hover:text-primary"
              >
                ✕
              </button>
            </div>
            <dl className="mt-2 space-y-1 border-t border-edge/60 pt-2 text-[0.7rem]">
              <div className="flex justify-between">
                <dt className="text-muted">{t.mp.catalog.price}</dt>
                <dd className="font-extrabold tabular-nums">{formatCents(item.priceCents, locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t.mp.catalog.availability}</dt>
                <dd className={item.stock > 0 ? "font-semibold text-success" : "text-muted"}>
                  {item.stock > 0 ? fill(t.mp.card.inStockCount, { count: item.stock }) : t.card.previewOnly}
                </dd>
              </div>
              {item.rating && Number(item.rating) > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-muted">★</dt>
                  <dd className="font-semibold tabular-nums">{item.rating} ({item.reviewCount ?? 0})</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
