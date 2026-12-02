"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import type { AppliedProductFilters } from "@/lib/catalog";
import { fill, locName } from "@/lib/i18n/dictionary";
import { useI18n } from "./locale-provider";

type CategoryFacet = {
  id: number;
  slug: string;
  name: string;
  nameAr: string;
  icon: string;
  productCount?: number;
};

function buildUrl(next: Partial<AppliedProductFilters>, current: AppliedProductFilters): string {
  const merged = { ...current, ...next };
  const sp = new URLSearchParams();
  if (merged.q.trim()) sp.set("q", merged.q.trim());
  if (merged.category) sp.set("category", merged.category);
  if (merged.sort && merged.sort !== "newest") sp.set("sort", merged.sort);
  if (merged.minPrice) sp.set("minPrice", merged.minPrice);
  if (merged.maxPrice) sp.set("maxPrice", merged.maxPrice);
  if (merged.minRating > 0) sp.set("minRating", String(merged.minRating));
  if (merged.inStock) sp.set("inStock", "1");
  if (merged.featured) sp.set("featured", "1");
  if (merged.deals) sp.set("deals", "1");
  if (merged.delivery) sp.set("delivery", merged.delivery);
  if (merged.view === "list") sp.set("view", "list");
  const qs = sp.toString();
  return qs ? `/products?${qs}` : "/products";
}

function PriceRangeForm({
  initialMin,
  initialMax,
  minLabel,
  maxLabel,
  applyLabel,
  onApply,
}: {
  initialMin: string;
  initialMax: string;
  minLabel: string;
  maxLabel: string;
  applyLabel: string;
  onApply: (min: string, max: string) => void;
}) {
  const [minInput, setMinInput] = useState(initialMin);
  const [maxInput, setMaxInput] = useState(initialMax);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onApply(minInput.trim(), maxInput.trim());
      }}
      className="mt-2.5 flex items-center gap-1.5"
    >
      <input
        type="number"
        min="0"
        max="10000"
        step="1"
        value={minInput}
        onChange={(e) => setMinInput(e.target.value)}
        placeholder={minLabel}
        aria-label={minLabel}
        className="input-dark min-w-0 px-2 py-1.5 text-xs"
      />
      <span className="text-muted">–</span>
      <input
        type="number"
        min="0"
        max="10000"
        step="1"
        value={maxInput}
        onChange={(e) => setMaxInput(e.target.value)}
        placeholder={maxLabel}
        aria-label={maxLabel}
        className="input-dark min-w-0 px-2 py-1.5 text-xs"
      />
      <button type="submit" className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs">
        {applyLabel}
      </button>
    </form>
  );
}

export function ProductFiltersSidebar({
  categories,
  applied,
}: {
  categories: CategoryFacet[];
  applied: AppliedProductFilters;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const { locale, t } = useI18n();

  const apply = (patch: Partial<AppliedProductFilters>) => {
    startTransition(() => {
      router.push(buildUrl(patch, applied));
    });
  };

  const pricePresets = [
    { label: t.mp.catalog.anyPrice, min: "", max: "" },
    { label: t.mp.catalog.under10, min: "", max: "10" },
    { label: t.mp.catalog.price10to25, min: "10", max: "25" },
    { label: t.mp.catalog.price25to50, min: "25", max: "50" },
    { label: t.mp.catalog.over50, min: "50", max: "" },
  ];

  const deliveryOptions = [
    { value: "", label: t.mp.catalog.allDeliveryTypes },
    { value: "none", label: t.mp.card.reqInstant },
    { value: "player-id", label: t.mp.card.reqPlayerId },
    { value: "region", label: t.mp.card.reqRegion },
    { value: "activation-email", label: t.mp.card.reqEmail },
  ];

  return (
    <div className="space-y-5 text-xs">
      {/* Department / Category */}
      <div>
        <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
          {t.mp.catalog.department}
        </h3>
        <ul className="space-y-1">
          <li>
            <button
              type="button"
              onClick={() => apply({ category: "" })}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-start transition ${
                !applied.category
                  ? "bg-primary/12 font-bold text-primary"
                  : "text-foreground/90 hover:bg-hover"
              }`}
            >
              <span>{t.mp.catalog.allDepartments}</span>
            </button>
          </li>
          {categories.map((cat) => {
            const active = applied.category === cat.slug;
            return (
              <li key={cat.id}>
                <button
                  type="button"
                  onClick={() => apply({ category: active ? "" : cat.slug })}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start transition ${
                    active
                      ? "bg-primary/12 font-bold text-primary"
                      : "text-foreground/90 hover:bg-hover"
                  }`}
                >
                  <span className="truncate">
                    <span aria-hidden="true" className="me-1.5">{cat.icon}</span>
                    {locName(cat, locale)}
                  </span>
                  {typeof cat.productCount === "number" && (
                    <span className="shrink-0 text-[0.68rem] text-muted tabular-nums">
                      {cat.productCount}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Price Facet */}
      <div className="border-t border-edge pt-4">
        <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
          {t.mp.catalog.price}
        </h3>
        <ul className="space-y-1">
          {pricePresets.map((p) => {
            const active = applied.minPrice === p.min && applied.maxPrice === p.max;
            return (
              <li key={p.label}>
                <button
                  type="button"
                  onClick={() => apply({ minPrice: p.min, maxPrice: p.max })}
                  className={`w-full rounded-md px-2 py-1 text-start transition ${
                    active ? "font-bold text-primary" : "text-foreground/90 hover:text-primary"
                  }`}
                >
                  {p.label}
                </button>
              </li>
            );
          })}
        </ul>
        <PriceRangeForm
          key={`${applied.minPrice}::${applied.maxPrice}`}
          initialMin={applied.minPrice}
          initialMax={applied.maxPrice}
          minLabel={t.mp.catalog.minPrice}
          maxLabel={t.mp.catalog.maxPrice}
          applyLabel={t.mp.catalog.applyPrice}
          onApply={(minPrice, maxPrice) => apply({ minPrice, maxPrice })}
        />
      </div>

      {/* Customer Review Facet */}
      <div className="border-t border-edge pt-4">
        <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
          {t.mp.catalog.customerReview}
        </h3>
        <ul className="space-y-1">
          {[4, 3, 2].map((stars) => {
            const active = applied.minRating === stars;
            return (
              <li key={stars}>
                <button
                  type="button"
                  onClick={() => apply({ minRating: active ? 0 : stars })}
                  className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-start transition ${
                    active ? "bg-primary/12 font-bold text-primary" : "hover:bg-hover"
                  }`}
                >
                  <span className="text-amber-500">
                    {"★".repeat(stars)}
                    {"☆".repeat(5 - stars)}
                  </span>
                  <span>{fill(t.mp.catalog.starsAndUp, { stars })}</span>
                </button>
              </li>
            );
          })}
          {applied.minRating > 0 && (
            <li>
              <button
                type="button"
                onClick={() => apply({ minRating: 0 })}
                className="px-2 py-1 text-muted hover:text-primary"
              >
                {t.mp.catalog.anyRating}
              </button>
            </li>
          )}
        </ul>
      </div>

      {/* Availability & Programs */}
      <div className="border-t border-edge pt-4 space-y-2">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
          {t.mp.catalog.availability} & {t.mp.catalog.programs}
        </h3>
        <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 hover:bg-hover">
          <input
            type="checkbox"
            checked={applied.inStock}
            onChange={(e) => apply({ inStock: e.target.checked })}
            className="h-4 w-4 accent-red-600"
          />
          <span>{t.mp.catalog.inStockOnly}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 hover:bg-hover">
          <input
            type="checkbox"
            checked={applied.featured}
            onChange={(e) => apply({ featured: e.target.checked })}
            className="h-4 w-4 accent-red-600"
          />
          <span>{t.mp.catalog.featuredOnly}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 hover:bg-hover">
          <input
            type="checkbox"
            checked={applied.deals}
            onChange={(e) => apply({ deals: e.target.checked })}
            className="h-4 w-4 accent-red-600"
          />
          <span>{t.mp.catalog.dealsOnly}</span>
        </label>
      </div>

      {/* Delivery Requirement */}
      <div className="border-t border-edge pt-4">
        <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-foreground">
          {t.mp.catalog.deliveryType}
        </h3>
        <ul className="space-y-1">
          {deliveryOptions.map((opt) => {
            const active = applied.delivery === opt.value;
            return (
              <li key={opt.value || "all"}>
                <button
                  type="button"
                  onClick={() => apply({ delivery: opt.value })}
                  className={`w-full rounded-md px-2 py-1 text-start transition ${
                    active ? "bg-primary/12 font-bold text-primary" : "hover:bg-hover"
                  }`}
                >
                  {opt.label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/**
 * Top Catalog Toolbar (Search/Filter chips + Sort dropdown + View toggle +
 * Mobile Filter Sheet trigger).
 */
export function ProductCatalogToolbar({
  categories,
  applied,
  resultCount,
}: {
  categories: CategoryFacet[];
  applied: AppliedProductFilters;
  resultCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { locale, t } = useI18n();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const apply = (patch: Partial<AppliedProductFilters>) => {
    startTransition(() => {
      router.push(buildUrl(patch, applied));
    });
  };

  const clearAll = () => {
    startTransition(() => {
      router.push(applied.view === "list" ? "/products?view=list" : "/products");
    });
  };

  const deliveryOptions = [
    { value: "none", label: t.mp.card.reqInstant },
    { value: "player-id", label: t.mp.card.reqPlayerId },
    { value: "region", label: t.mp.card.reqRegion },
    { value: "activation-email", label: t.mp.card.reqEmail },
  ];

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileDrawerOpen]);

  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (applied.q) {
    activeChips.push({
      key: "q",
      label: `“${applied.q}”`,
      clear: () => apply({ q: "" }),
    });
  }
  if (applied.category) {
    const cat = categories.find((c) => c.slug === applied.category);
    activeChips.push({
      key: "category",
      label: cat ? locName(cat, locale) : applied.category,
      clear: () => apply({ category: "" }),
    });
  }
  if (applied.minPrice || applied.maxPrice) {
    activeChips.push({
      key: "price",
      label: `$${applied.minPrice || "0"} – $${applied.maxPrice || "∞"}`,
      clear: () => apply({ minPrice: "", maxPrice: "" }),
    });
  }
  if (applied.minRating > 0) {
    activeChips.push({
      key: "rating",
      label: `${applied.minRating}★+`,
      clear: () => apply({ minRating: 0 }),
    });
  }
  if (applied.inStock) {
    activeChips.push({
      key: "inStock",
      label: t.mp.catalog.inStockOnly,
      clear: () => apply({ inStock: false }),
    });
  }
  if (applied.featured) {
    activeChips.push({
      key: "featured",
      label: t.mp.catalog.featuredOnly,
      clear: () => apply({ featured: false }),
    });
  }
  if (applied.deals) {
    activeChips.push({
      key: "deals",
      label: t.mp.catalog.dealsOnly,
      clear: () => apply({ deals: false }),
    });
  }
  if (applied.delivery) {
    const deliveryChoice = deliveryOptions.find((o) => o.value === applied.delivery);
    activeChips.push({
      key: "delivery",
      label: deliveryChoice?.label ?? applied.delivery,
      clear: () => apply({ delivery: "" }),
    });
  }

  const sortOptions: { value: AppliedProductFilters["sort"]; label: string }[] = [
    { value: "newest", label: t.filters.newest },
    { value: "popular", label: t.mp.catalog.sortPopular },
    { value: "rating", label: t.mp.catalog.sortAvgReview },
    { value: "price-asc", label: t.filters.priceAsc },
    { value: "price-desc", label: t.filters.priceDesc },
  ];

  const mobileSheet =
    mobileDrawerOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[95] lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={t.mp.catalog.sidebarTitle}
          >
            <div
              aria-hidden="true"
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            />
            <aside className="drawer-panel fixed inset-y-0 start-0 flex h-dvh w-[min(21rem,90vw)] flex-col border-e border-edge bg-card text-foreground shadow-2xl">
              <div className="flex items-center justify-between border-b border-edge px-4 py-3">
                <h2 className="text-sm font-extrabold">{t.mp.catalog.sidebarTitle}</h2>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="tap rounded-md border border-edge px-2.5 text-xs font-bold"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <ProductFiltersSidebar categories={categories} applied={applied} />
              </div>
              <div className="flex items-center gap-2 border-t border-edge bg-raised/60 p-3">
                <button
                  type="button"
                  onClick={() => {
                    clearAll();
                    setMobileDrawerOpen(false);
                  }}
                  className="btn-secondary flex-1 py-2 text-xs"
                >
                  {t.mp.catalog.clearAll}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="btn-primary flex-1 py-2 text-xs"
                >
                  {t.mp.catalog.applyAndClose}
                </button>
              </div>
            </aside>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div
        className={`mp-card mb-4 p-3 transition-opacity sm:px-4 ${pending ? "opacity-65" : ""}`}
      >
        {/* Search inside the catalogue. Submits the same `q` parameter the
            header omnibox uses, so results and API stay identical. */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("q");
            apply({ q: String(value ?? "").trim() });
          }}
          role="search"
          className="mb-3 flex items-center gap-2"
        >
          <label htmlFor="catalog-search" className="sr-only">
            {t.mp.catalog.searchInCatalog}
          </label>
          <input
            key={applied.q}
            id="catalog-search"
            name="q"
            type="search"
            defaultValue={applied.q}
            placeholder={t.mp.catalog.searchInCatalog}
            aria-label={t.mp.catalog.searchInCatalog}
            className="input-dark min-h-9 min-w-0 flex-1 px-3 py-1.5 text-xs sm:text-sm"
          />
          <button type="submit" className="btn-primary min-h-9 shrink-0 px-3 py-1.5 text-xs">
            {t.mp.catalog.searchSubmit}
          </button>
          {applied.q && (
            <button
              type="button"
              onClick={() => apply({ q: "" })}
              className="btn-secondary min-h-9 shrink-0 px-2.5 py-1.5 text-xs"
              aria-label={t.mp.catalog.searchClear}
            >
              ✕
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Result count + Mobile Filter button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="btn-secondary min-h-9 px-3 py-1.5 text-xs lg:hidden"
            >
              <span aria-hidden="true">⚙</span>
              <span>{t.mp.catalog.mobileFiltersBtn}</span>
              {activeChips.length > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[0.65rem] font-extrabold text-white">
                  {activeChips.length}
                </span>
              )}
            </button>
            <p className="text-xs font-semibold text-muted sm:text-sm">
              {fill(t.mp.catalog.showingResults, { count: resultCount })}
            </p>
          </div>

          {/* Right: Sort Dropdown + View Mode Toggle */}
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="catalog-sort">
              {t.filters.sortAria}
            </label>
            <select
              id="catalog-sort"
              value={applied.sort}
              onChange={(e) =>
                apply({ sort: e.target.value as AppliedProductFilters["sort"] })
              }
              aria-label={t.filters.sortAria}
              className="input-dark w-auto min-h-9 py-1.5 pe-7 ps-2.5 text-xs font-semibold"
            >
              {sortOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label={t.a11y.viewMode}
              className="inline-flex rounded-md border border-edge bg-raised p-0.5"
            >
              <button
                type="button"
                onClick={() => apply({ view: "grid" })}
                aria-label={t.mp.catalog.viewGrid}
                aria-pressed={applied.view === "grid"}
                className={`rounded px-2 py-1 text-xs font-bold ${
                  applied.view === "grid"
                    ? "bg-card text-primary shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                ⊞
              </button>
              <button
                type="button"
                onClick={() => apply({ view: "list" })}
                aria-label={t.mp.catalog.viewList}
                aria-pressed={applied.view === "list"}
                className={`rounded px-2 py-1 text-xs font-bold ${
                  applied.view === "list"
                    ? "bg-card text-primary shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                ☰
              </button>
            </div>
          </div>
        </div>

        {/* Active Filter Chips Row */}
        {activeChips.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-edge pt-2.5 text-xs">
            <span className="font-semibold text-muted">{t.mp.catalog.activeFilters}</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-semibold text-primary hover:bg-primary/20"
              >
                <span>{chip.label}</span>
                <span aria-hidden="true">✕</span>
              </button>
            ))}
            <button
              type="button"
              onClick={clearAll}
              className="ms-1 font-bold text-muted underline hover:text-foreground"
            >
              {t.mp.catalog.clearAll}
            </button>
          </div>
        )}
      </div>
      {mobileSheet}
    </>
  );
}
