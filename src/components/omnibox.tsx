"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OmniboxIndex } from "@/lib/catalog";
import { fill, locName } from "@/lib/i18n/dictionary";
import { formatCents } from "@/lib/money";
import { useI18n } from "./locale-provider";

type OmniboxItem = OmniboxIndex["products"][number];
type OmniboxCategory = OmniboxIndex["categories"][number];

type Hit =
  | { kind: "product"; key: string; href: string; item: OmniboxItem }
  | { kind: "category"; key: string; href: string; category: OmniboxCategory }
  | { kind: "route"; key: string; href: string; label: string; hint: string; icon: string };

let sharedIndexCache: OmniboxIndex | null = null;
let sharedIndexPromise: Promise<OmniboxIndex | null> | null = null;

function loadOmniboxIndex(): Promise<OmniboxIndex | null> {
  if (sharedIndexCache) return Promise.resolve(sharedIndexCache);
  if (sharedIndexPromise) return sharedIndexPromise;
  sharedIndexPromise = fetch("/api/catalog/omnibox", { credentials: "same-origin" })
    .then((res) => (res.ok ? res.json() : null))
    .then((body: { ok?: boolean; data?: OmniboxIndex } | null) => {
      if (body?.ok && body.data) {
        sharedIndexCache = body.data;
        return body.data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      sharedIndexPromise = null;
    });
  return sharedIndexPromise;
}

const STATIC_DEPARTMENTS = [
  { slug: "subscriptions", en: "AI & Subscriptions", ar: "الاشتراكات والذكاء الاصطناعي" },
  { slug: "game-topups", en: "Games & Top-ups", ar: "الألعاب والشحن" },
  { slug: "gift-cards", en: "Gift Cards", ar: "بطاقات الهدايا" },
  { slug: "software-keys", en: "Software & Services", ar: "البرامج والخدمات" },
] as const;

function OmniboxSynced(props: {
  variant?: "marketplace" | "trigger";
  enableGlobalShortcut?: boolean;
}) {
  const searchParams = useSearchParams();
  const urlQ = searchParams?.get("q") ?? "";
  const urlCat = searchParams?.get("category") ?? "";
  return <OmniboxInner key={`${urlQ}::${urlCat}`} initialQ={urlQ} initialCat={urlCat} {...props} />;
}

function OmniboxInner({
  variant = "marketplace",
  enableGlobalShortcut = false,
  initialQ = "",
  initialCat = "",
}: {
  variant?: "marketplace" | "trigger";
  enableGlobalShortcut?: boolean;
  initialQ?: string;
  initialCat?: string;
}) {
  const router = useRouter();
  const { locale, t } = useI18n();

  const [query, setQuery] = useState(initialQ);
  const [department, setDepartment] = useState(initialCat);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalQuery, setModalQuery] = useState("");
  const [index, setIndex] = useState<OmniboxIndex | null>(sharedIndexCache);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const modalInputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const modalListboxId = useId();

  const ensureIndex = useCallback(() => {
    if (sharedIndexCache) {
      setIndex(sharedIndexCache);
      return;
    }
    setLoading(true);
    void loadOmniboxIndex().then((data) => {
      if (data) setIndex(data);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!enableGlobalShortcut) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const inField =
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        ensureIndex();
        setModalOpen((v) => !v);
        return;
      }
      if (!inField && event.key === "/") {
        event.preventDefault();
        ensureIndex();
        if (inlineInputRef.current && inlineInputRef.current.offsetParent !== null) {
          inlineInputRef.current.focus();
          setDropdownOpen(true);
        } else {
          setModalOpen(true);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enableGlobalShortcut, ensureIndex]);

  useEffect(() => {
    if (!dropdownOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [dropdownOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    const id = window.setTimeout(() => modalInputRef.current?.focus(), 16);
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.clearTimeout(id);
      document.documentElement.style.overflow = prevOverflow;
    };
  }, [modalOpen]);

  const quickRoutes = useMemo<Hit[]>(
    () => [
      {
        kind: "route",
        key: "route:products",
        href: "/products",
        label: t.mp.nav.all,
        hint: t.omnibox.products,
        icon: "◈",
      },
      {
        kind: "route",
        key: "route:offers",
        href: "/offers",
        label: t.mp.nav.deals,
        hint: t.bento.dealsText,
        icon: "✦",
      },
      {
        kind: "route",
        key: "route:orders",
        href: "/account/orders",
        label: t.hub.orders,
        hint: t.hub.ordersText,
        icon: "🔐",
      },
      {
        kind: "route",
        key: "route:wallet",
        href: "/account/wallet",
        label: t.hub.wallet,
        hint: t.hub.walletText,
        icon: "💳",
      },
      {
        kind: "route",
        key: "route:seller",
        href: "/seller",
        label: t.hub.seller,
        hint: t.hub.sellerText,
        icon: "🏪",
      },
    ],
    [t],
  );

  const computeHits = useCallback(
    (rawText: string, catFilter: string): Hit[] => {
      const q = rawText.trim().toLocaleLowerCase();
      if (!index) return q ? [] : quickRoutes;

      const products = index.products.filter((p) => {
        if (catFilter && p.categorySlug !== catFilter) return false;
        if (!q) return true;
        return (
          p.name.toLocaleLowerCase().includes(q) ||
          p.nameAr.toLocaleLowerCase().includes(q) ||
          p.slug.includes(q) ||
          p.categorySlug.includes(q)
        );
      });

      const categories = !q
        ? index.categories
        : index.categories.filter(
            (c) =>
              c.name.toLocaleLowerCase().includes(q) ||
              c.nameAr.toLocaleLowerCase().includes(q) ||
              c.slug.includes(q),
          );

      const routes = !q
        ? quickRoutes
        : quickRoutes.filter(
            (r) =>
              r.kind === "route" &&
              (r.label.toLocaleLowerCase().includes(q) || r.hint.toLocaleLowerCase().includes(q)),
          );

      const out: Hit[] = [];
      for (const item of products.slice(0, q ? 7 : 5)) {
        out.push({ kind: "product", key: `p:${item.slug}`, href: `/products/${item.slug}`, item });
      }
      if (!catFilter) {
        for (const category of categories.slice(0, 4)) {
          out.push({
            kind: "category",
            key: `c:${category.slug}`,
            href: `/products?category=${category.slug}`,
            category,
          });
        }
      }
      for (const r of routes.slice(0, q ? 2 : 3)) out.push(r);
      return out;
    },
    [index, quickRoutes],
  );

  const inlineHits = useMemo(() => computeHits(query, department), [computeHits, query, department]);
  const modalHits = useMemo(() => computeHits(modalQuery, ""), [computeHits, modalQuery]);

  const submitCatalogSearch = useCallback(
    (text: string, cat: string) => {
      const sp = new URLSearchParams();
      const trimmed = text.trim();
      if (trimmed) sp.set("q", trimmed);
      if (cat) sp.set("category", cat);
      const qs = sp.toString();
      setDropdownOpen(false);
      setModalOpen(false);
      router.push(qs ? `/products?${qs}` : "/products");
    },
    [router],
  );

  const goHit = useCallback(
    (href: string) => {
      setDropdownOpen(false);
      setModalOpen(false);
      router.push(href);
    },
    [router],
  );

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setModalQuery("");
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  function handleListKeyDown(
    event: React.KeyboardEvent<HTMLInputElement>,
    hits: Hit[],
    isModal: boolean,
  ) {
    if (event.key === "Escape") {
      if (isModal) {
        event.preventDefault();
        closeModal();
      } else if (dropdownOpen) {
        event.preventDefault();
        setDropdownOpen(false);
      }
      return;
    }
    if (!isModal && !dropdownOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setDropdownOpen(true);
      ensureIndex();
      return;
    }
    if (event.key === "ArrowDown" && hits.length > 0) {
      event.preventDefault();
      setActive((i) => (i + 1) % hits.length);
    } else if (event.key === "ArrowUp" && hits.length > 0) {
      event.preventDefault();
      setActive((i) => (i - 1 + hits.length) % hits.length);
    } else if (event.key === "Enter" && isModal) {
      event.preventDefault();
      const current = hits[active];
      if (current) goHit(current.href);
      else if (modalQuery.trim()) submitCatalogSearch(modalQuery, "");
    }
  }

  const renderHitOption = (hit: Hit, i: number, isActive: boolean, idPrefix: string) => (
    <li
      key={hit.key}
      id={`${idPrefix}-opt-${i}`}
      role="option"
      aria-selected={isActive}
      onMouseEnter={() => setActive(i)}
      onMouseDown={(e) => {
        e.preventDefault();
        goHit(hit.href);
      }}
      className={`suggest-row flex cursor-pointer items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-xs sm:text-sm ${
        isActive ? "bg-hover text-foreground" : "text-foreground/90"
      }`}
    >
      {hit.kind === "product" && (
        <>
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-edge bg-raised text-base"
            >
              {hit.item.icon}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{locName(hit.item, locale)}</span>
              <span className="block truncate text-[0.7rem] text-muted">
                {locale === "ar" ? hit.item.categoryNameAr : hit.item.categoryName}
              </span>
            </span>
          </span>
          <span className="shrink-0 font-extrabold tabular-nums text-foreground">
            {formatCents(hit.item.priceCents, locale)}
          </span>
        </>
      )}
      {hit.kind === "category" && (
        <>
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-edge bg-raised text-base"
            >
              {hit.category.icon}
            </span>
            <span className="truncate font-semibold">{locName(hit.category, locale)}</span>
          </span>
          <span className="badge-neutral shrink-0">{t.omnibox.categories}</span>
        </>
      )}
      {hit.kind === "route" && (
        <>
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-edge bg-raised text-sm"
            >
              {hit.icon}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{hit.label}</span>
              <span className="block truncate text-[0.7rem] text-muted">{hit.hint}</span>
            </span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-xs text-muted">↵</span>
        </>
      )}
    </li>
  );

  const activeModalKey = modalHits[active] ? `${modalListboxId}-opt-${active}` : undefined;
  const activeInlineKey =
    dropdownOpen && inlineHits[active] ? `${listboxId}-opt-${active}` : undefined;

  const dialog = modalOpen ? (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center p-3 pt-[9vh] sm:p-6 sm:pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label={t.omnibox.dialogTitle}
    >
      <div
        aria-hidden="true"
        onClick={closeModal}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
      />
      <div className="command-panel enter-pop relative z-10 w-full max-w-xl overflow-hidden text-foreground">
        <div className="flex items-center gap-2.5 border-b border-edge px-3.5 py-2.5">
          <span aria-hidden="true" className="text-sm text-muted">⌕</span>
          <input
            ref={modalInputRef}
            type="search"
            value={modalQuery}
            onChange={(e) => {
              setModalQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => handleListKeyDown(e, modalHits, true)}
            role="combobox"
            aria-expanded="true"
            aria-controls={modalListboxId}
            aria-activedescendant={activeModalKey}
            aria-autocomplete="list"
            placeholder={t.omnibox.placeholder}
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-foreground outline-none placeholder:text-muted"
          />
          {modalQuery && (
            <button
              type="button"
              onClick={() => {
                setModalQuery("");
                setActive(0);
                modalInputRef.current?.focus();
              }}
              aria-label={t.mp.header.searchClear}
              className="rounded px-1.5 py-0.5 text-xs text-muted hover:text-foreground"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            onClick={closeModal}
            aria-label={t.omnibox.close}
            className="tap rounded-md border border-edge px-2.5 text-xs font-semibold text-muted hover:text-foreground"
          >
            Esc
          </button>
        </div>

        <ul
          id={modalListboxId}
          role="listbox"
          aria-label={t.omnibox.results}
          className="max-h-[min(62vh,24rem)] overflow-y-auto p-2"
        >
          {loading && modalHits.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-muted">{t.omnibox.loading}</li>
          )}
          {!loading && modalHits.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-muted">
              <p>{fill(t.omnibox.empty, { q: modalQuery.trim() })}</p>
              <p className="mt-1 text-[0.7rem]">{t.omnibox.emptyHint}</p>
              {modalQuery.trim() && (
                <button
                  type="button"
                  onClick={() => submitCatalogSearch(modalQuery, "")}
                  className="btn-primary mt-3 px-4 py-1.5 text-xs"
                >
                  {t.omnibox.seeAll}: “{modalQuery.trim()}”
                </button>
              )}
            </li>
          )}
          {modalHits.map((hit, i) => renderHitOption(hit, i, i === active, modalListboxId))}
        </ul>

        <div className="flex items-center justify-between gap-2 border-t border-edge bg-raised/60 px-3.5 py-2 text-[0.68rem] text-muted">
          <span>{t.omnibox.hintKeys}</span>
          {modalQuery.trim() ? (
            <button
              type="button"
              onClick={() => submitCatalogSearch(modalQuery, "")}
              className="font-semibold text-primary hover:underline"
            >
              {t.omnibox.seeAll} →
            </button>
          ) : (
            <span>E-Vora</span>
          )}
        </div>
      </div>
    </div>
  ) : null;

  if (variant === "trigger") {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            ensureIndex();
            setModalOpen(true);
          }}
          aria-label={t.omnibox.open}
          className="tap group flex items-center gap-2 rounded-lg border border-edge bg-card px-3 py-1.5 text-xs text-muted hover:text-foreground"
        >
          <span aria-hidden="true">⌕</span>
          <span>{t.omnibox.open}</span>
        </button>
        {typeof document !== "undefined" && dialog ? createPortal(dialog, document.body) : null}
      </>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submitCatalogSearch(query, department);
        }}
        className="mp-search-shell h-9 sm:h-11"
      >
        <select
          value={department}
          onChange={(e) => {
            setDepartment(e.target.value);
            setActive(0);
          }}
          aria-label={t.mp.header.searchCategoryAria}
          className="mp-search-cat max-w-[5.75rem] shrink-0 truncate sm:max-w-[9.5rem]"
        >
          <option value="">{t.mp.header.allCategories}</option>
          {STATIC_DEPARTMENTS.map((d) => (
            <option key={d.slug} value={d.slug}>
              {locale === "ar" ? d.ar : d.en}
            </option>
          ))}
        </select>

        <input
          ref={inlineInputRef}
          type="search"
          value={query}
          onFocus={() => {
            ensureIndex();
            setDropdownOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            ensureIndex();
            setDropdownOpen(true);
          }}
          onKeyDown={(e) => handleListKeyDown(e, inlineHits, false)}
          role="combobox"
          aria-expanded={dropdownOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeInlineKey}
          aria-autocomplete="list"
          aria-label={t.mp.header.searchInputAria}
          placeholder={t.mp.header.searchPlaceholder}
          className="min-w-0 flex-1 bg-transparent px-2.5 text-xs text-[color:var(--mp-search-fg)] outline-none placeholder:text-[color:var(--mp-search-placeholder)] sm:px-3 sm:text-sm"
        />

        {query.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActive(0);
              inlineInputRef.current?.focus();
            }}
            aria-label={t.mp.header.searchClear}
            className="inline-flex shrink-0 items-center justify-center px-2 text-xs font-bold text-[color:var(--mp-search-placeholder)] hover:text-[color:var(--mp-search-fg)]"
          >
            ✕
          </button>
        )}

        <button
          type="submit"
          aria-label={t.mp.header.searchSubmit}
          className="mp-search-btn shrink-0"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className="h-4 w-4 sm:h-5 sm:w-5"
          >
            <circle cx="8.75" cy="8.75" r="5.5" />
            <path d="M13 13l4.25 4.25" strokeLinecap="round" />
          </svg>
        </button>
      </form>

      {dropdownOpen && (
        <div className="suggest-panel mp-card absolute inset-x-0 top-[calc(100%+0.35rem)] z-50 overflow-hidden border border-edge bg-card text-foreground shadow-xl">
          <div className="flex items-center justify-between border-b border-edge bg-raised/60 px-3 py-1.5 text-[0.68rem] font-semibold text-muted">
            <span>{t.mp.header.quickSearchHint}</span>
            <span className="hidden font-mono sm:inline">{t.omnibox.shortcut}</span>
          </div>
          <ul
            id={listboxId}
            role="listbox"
            aria-label={t.omnibox.results}
            className="max-h-80 overflow-y-auto p-1.5"
          >
            {loading && inlineHits.length === 0 && (
              <li className="px-3 py-5 text-center text-xs text-muted">{t.omnibox.loading}</li>
            )}
            {!loading && inlineHits.length === 0 && (
              <li className="px-3 py-5 text-center text-xs text-muted">
                <p>{fill(t.omnibox.empty, { q: query.trim() })}</p>
                <p className="mt-1 text-[0.7rem]">{t.omnibox.emptyHint}</p>
                {query.trim() && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      submitCatalogSearch(query, department);
                    }}
                    className="btn-primary mt-2.5 px-3.5 py-1.5 text-xs"
                  >
                    {t.omnibox.seeAll}: “{query.trim()}”
                  </button>
                )}
              </li>
            )}
            {inlineHits.map((hit, i) => renderHitOption(hit, i, i === active, listboxId))}
          </ul>
        </div>
      )}

      {typeof document !== "undefined" && dialog ? createPortal(dialog, document.body) : null}
    </div>
  );
}

export function Omnibox(props: {
  variant?: "marketplace" | "trigger";
  enableGlobalShortcut?: boolean;
}) {
  return (
    <Suspense
      fallback={
        <div className="mp-search-shell h-10 items-center px-3 text-xs text-[color:var(--mp-search-placeholder)] sm:h-11">
          …
        </div>
      }
    >
      <OmniboxSynced {...props} />
    </Suspense>
  );
}
