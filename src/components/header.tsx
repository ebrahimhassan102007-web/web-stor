"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fill, type Theme } from "@/lib/i18n/dictionary";
import { staticPages } from "@/lib/i18n/static-pages";
import { formatCents } from "@/lib/money";
import {
  WALLET_LOGIN_PATH,
  WALLET_PATH,
  formatDemoUsd,
} from "@/lib/wallet";
import { useCart } from "./cart-provider";
import { useI18n } from "./locale-provider";
import { Omnibox } from "./omnibox";
import { LanguageToggle, ThemeToggle } from "./preference-toggles";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type SessionIdentity = {
  authenticated: boolean;
  displayName: string | null;
  walletUsdCents: number | null;
};

type NavCategory = {
  slug: string;
  name: string;
  nameAr?: string | null;
  icon?: string | null;
};

export function Header({
  initialTheme = "dark",
  navCategories = [],
}: {
  initialTheme?: Theme;
  navCategories?: NavCategory[];
} = {}) {
  const { count } = useCart();
  const { locale, t } = useI18n();
  const infoLinks = staticPages[locale].footerLinks;
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const closingRef = useRef(false);
  // Focus may only be handed back to the toggle after the drawer has
  // unmounted and the `inert` background has been lifted (see the focus
  // effect below): focusing any earlier targets an inert header behind a
  // still-mounted aria-modal dialog, the browser refuses the focus() call,
  // and focus is left stranded on <body> when the drawer unmounts.
  const pendingFocusRef = useRef(false);
  const [identity, setIdentity] = useState<SessionIdentity>({
    authenticated: false,
    displayName: null,
    walletUsdCents: null,
  });
  const toggleRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerTitleId = useId();
  const prevCountRef = useRef(count);
  const [countPop, setCountPop] = useState(false);

  // Closing is animated to match the opening: the drawer slides out, then it
  // unmounts and focus returns to the toggle. Nothing waits on an animation
  // event, so a dropped frame can never leave the menu stuck open.
  const closeMenu = useCallback((returnFocus = false) => {
    if (closingRef.current) return;
    closingRef.current = true;
    pendingFocusRef.current = returnFocus;
    setMenuClosing(true);
    window.setTimeout(() => {
      closingRef.current = false;
      setMenuClosing(false);
      setMenuOpen(false);
    }, 180);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Honest session + wallet probe (P0-2: Add funds / إضافة رصيد).
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      fetch("/api/auth/session", { credentials: "same-origin", signal: ctrl.signal })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch("/api/wallet", { credentials: "same-origin", signal: ctrl.signal })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([sessionBody, walletBody]) => {
      const authenticated = Boolean(sessionBody?.ok && sessionBody.data?.authenticated);
      const u = sessionBody?.data?.user as
        | { displayName?: string | null; email?: string | null }
        | null
        | undefined;
      const rawName = u?.displayName?.trim() || u?.email?.split("@")[0] || null;
      const cents =
        typeof walletBody?.data?.balanceCents === "number"
          ? walletBody.data.balanceCents
          : typeof walletBody?.data?.usdCents === "number"
            ? walletBody.data.usdCents
            : null;
      setIdentity({
        authenticated,
        displayName: rawName,
        walletUsdCents: cents,
      });
    });
    return () => ctrl.abort();
  }, [pathname]);

  useEffect(() => {
    if (count !== prevCountRef.current) {
      prevCountRef.current = count;
      const on = window.setTimeout(() => setCountPop(true), 0);
      const off = window.setTimeout(() => setCountPop(false), 380);
      return () => {
        window.clearTimeout(on);
        window.clearTimeout(off);
      };
    }
  }, [count]);

  // Body scroll lock, inert background, Escape + focus trap while drawer is open (P0-1).
  useEffect(() => {
    if (!menuOpen) return;
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = "hidden";

    const drawerEl = drawerRef.current;
    const siblings = Array.from(document.body.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== drawerEl?.parentElement,
    );
    for (const el of siblings) el.setAttribute("inert", "");

    const focusables = drawerEl
      ? Array.from(drawerEl.querySelectorAll<HTMLElement>(FOCUSABLE))
      : [];
    focusables[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      }
      if (event.key !== "Tab" || !drawerEl) return;
      const items = Array.from(drawerEl.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const mql = window.matchMedia("(min-width: 1280px)");
    const onBp = (e: MediaQueryListEvent) => {
      if (e.matches) closeMenu(false);
    };

    document.addEventListener("keydown", onKeyDown);
    mql.addEventListener("change", onBp);
    return () => {
      root.style.overflow = prevOverflow;
      for (const el of siblings) el.removeAttribute("inert");
      document.removeEventListener("keydown", onKeyDown);
      mql.removeEventListener("change", onBp);
    };
  }, [menuOpen, closeMenu]);

  // Focus returns to the toggle only after the closing commit has run every
  // cleanup — the drawer is unmounted and `inert` is off the header — which
  // is the first moment focus() reliably lands (Escape, overlay click and
  // the drawer's close button all route through closeMenu(true)).
  useEffect(() => {
    if (menuOpen || !pendingFocusRef.current) return;
    pendingFocusRef.current = false;
    toggleRef.current?.focus();
  }, [menuOpen]);

  // P0-2 copy localized for EN/AR ("Add funds" / "إضافة رصيد").
  const addFundsLabel = locale === "ar" ? "إضافة رصيد" : "Add funds";
  const demoBadgeLabel = locale === "ar" ? "معاينة" : "Preview";
  const addFundsHref = identity.authenticated ? WALLET_PATH : WALLET_LOGIN_PATH;
  const formattedBalance =
    identity.walletUsdCents !== null && identity.walletUsdCents > 0
      ? formatCents(identity.walletUsdCents, locale)
      : formatDemoUsd();
  const helloLine =
    identity.authenticated && identity.displayName
      ? fill(t.mp.header.helloUser, { name: identity.displayName })
      : t.mp.header.helloSignIn;

  // Main Marketplace Navigation Bar (Requirement 3).
  const rail = [
    { href: "/products", label: t.mp.nav.all, match: (p: string) => p === "/products" },
    { href: "/offers", label: t.mp.nav.deals, match: (p: string) => p.startsWith("/offers"), hot: true },
    { href: "/markets", label: locale === "ar" ? "الأسواق" : "Markets", match: (p: string) => p.startsWith("/markets") },
    ...navCategories.slice(0, 6).map((category) => ({
      href: `/products?category=${category.slug}`,
      label: (locale === "ar" && category.nameAr ? category.nameAr : category.name) ?? category.slug,
      icon: category.icon ?? undefined,
      match: (p: string) => p.includes(`category=${category.slug}`),
    })),
    { href: "/products?sort=newest", label: t.mp.nav.newArrivals, match: () => false },
    { href: "/products?sort=popular", label: t.mp.nav.bestSellers, match: () => false },
    { href: "/seller", label: t.mp.nav.sellOnEvora, match: (p: string) => p.startsWith("/seller"), accent: true },
    { href: "/support-bot", label: t.mp.nav.support, match: (p: string) => p.startsWith("/support-bot") },
  ] as const;

  // Sixteen navigation destinations, plus the separate drawer-add-funds action.
  const navItems = [
    { href: "/", label: t.nav.home, group: "shop" },
    { href: "/products", label: t.mp.nav.all, group: "shop" },
    { href: "/offers", label: t.mp.nav.deals, group: "shop" },
    { href: "/markets", label: locale === "ar" ? "الأسواق" : "Markets", group: "shop" },
    ...navCategories.slice(0, 3).map((category) => ({
      href: `/products?category=${category.slug}`,
      label: (locale === "ar" && category.nameAr ? category.nameAr : category.name) ?? category.slug,
      group: "shop" as const,
    })),
    { href: "/support-bot", label: t.mp.nav.support, group: "support" },
    { href: "/about", label: infoLinks.about, group: "support" },
    { href: "/faq", label: infoLinks.faq, group: "support" },
    { href: "/contact", label: infoLinks.contact, group: "support" },
    { href: "/account", label: t.nav.account, group: "account" },
    { href: "/seller", label: t.mp.nav.sellOnEvora, group: "account" },
    { href: "/policies/privacy", label: infoLinks.privacy, group: "legal" },
    { href: "/policies/terms", label: infoLinks.terms, group: "legal" },
    { href: "/policies/delivery-refunds", label: infoLinks.deliveryRefunds, group: "legal" },
  ] as const;

  const drawerGroupTitles = {
    shop: t.footer.shop,
    account: t.nav.account,
    support: infoLinks.heading,
    legal: locale === "ar" ? "السياسات القانونية" : "Legal & policies",
  } as const;

  const drawer = (
    <div className="fixed inset-0 z-[90]" data-testid="nav-drawer-root">
        <div
          aria-hidden="true"
          data-testid="menu-overlay"
          onClick={() => closeMenu(true)}
          data-closing={menuClosing ? "true" : undefined}
          className="drawer-backdrop fixed inset-0 bg-black/65 backdrop-blur-xs"
        />
        <aside
          ref={drawerRef}
          id="mobile-nav"
          data-testid="nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby={drawerTitleId}
          data-closing={menuClosing ? "true" : undefined}
          className="drawer-panel fixed inset-y-0 end-0 flex h-dvh w-[min(22rem,92vw)] max-w-full flex-col border-s border-edge bg-card text-foreground shadow-2xl"
        >
          <div className="mp-header-top flex items-center justify-between gap-2 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-black text-white"
              >
                {identity.displayName ? identity.displayName[0]?.toUpperCase() : "👤"}
              </span>
              <div className="min-w-0">
                <span id={drawerTitleId} className="block truncate text-sm font-extrabold text-[color:var(--mp-header-fg)]">
                  {helloLine}
                </span>
                <span className="block truncate text-[0.68rem] text-[color:var(--mp-header-muted)]">
                  {t.mp.home.heroBadge}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => closeMenu(true)}
              aria-label={t.nav.menuToggle}
              className="tap rounded-md border border-[color:var(--mp-header-border)] bg-[color:var(--mp-header-chip)] px-2.5 text-sm font-bold text-[color:var(--mp-header-fg)] hover:bg-[color:var(--mp-header-hover)]"
            >
              ✕
            </button>
          </div>

          <nav
            aria-label={t.nav.menuToggle}
            className="drawer-items flex-1 overflow-y-auto overscroll-contain p-3.5"
          >
            <div className="mb-3.5 rounded-lg border border-edge bg-raised p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted">{t.walletHub.heroLabel}</span>
                <span className="badge-champagne">{demoBadgeLabel}</span>
              </div>
              <p className="mt-1 text-lg font-extrabold tabular-nums">{formattedBalance}</p>
              <p className="mt-0.5 text-[0.7rem] text-muted">{t.walletHub.heroNote}</p>
              <Link
                href={addFundsHref}
                data-testid="drawer-add-funds"
                onClick={() => closeMenu(false)}
                className="btn-primary mt-2.5 w-full min-h-11 py-2 text-xs"
              >
                <span aria-hidden="true">+</span>
                <span>{addFundsLabel}</span>
              </Link>
            </div>

            {(["shop", "account", "support", "legal"] as const).map((group) => (
              <div key={group} className="mb-3 last:mb-0">
                <p className="px-2 pb-1 text-[0.68rem] font-extrabold uppercase tracking-wider text-muted">
                  {drawerGroupTitles[group]}
                </p>
                <ul className="space-y-0.5">
                  {navItems
                    .filter((item) => item.group === group)
                    .map((item) => {
                      const active =
                        item.href === "/"
                          ? pathname === "/"
                          : !item.href.includes("?") && pathname.startsWith(item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => closeMenu(false)}
                            aria-current={active ? "page" : undefined}
                            className={`flex min-h-10 items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition ${
                              active
                                ? "bg-primary/12 font-bold text-primary"
                                : "text-foreground/90 hover:bg-hover"
                            }`}
                          >
                            <span className="truncate">{item.label}</span>
                            <span aria-hidden="true" className="text-xs text-muted">›</span>
                          </Link>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-edge bg-raised/60 px-3.5 py-2.5">
            <LanguageToggle />
            <ThemeToggle initialTheme={initialTheme} />
          </div>
        </aside>
      </div>
  );

  return (
    <>
      <header
        data-scrolled={scrolled ? "true" : "false"}
        className="site-header sticky top-0 z-40"
      >
        {/* Tier 1 — Primary Marketplace Command Header */}
        <div className="mp-header-top">
          <div className="shell flex h-12 items-center justify-between gap-1.5 sm:h-16 sm:gap-3">
            <div className="flex shrink-0 items-center gap-2.5">
              <Link
                href="/"
                className="group flex shrink-0 items-center gap-2 rounded-md py-1 pe-1 transition hover:opacity-95"
              >
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-primary-dim text-sm font-black text-white shadow-sm sm:h-9 sm:w-9 sm:text-base">
                  E
                </span>
                <span className="leading-tight">
                  <span className="block text-sm font-black tracking-tight text-[color:var(--mp-header-fg)] sm:text-base">
                    E-Vora
                  </span>
                  <span className="hidden text-[0.62rem] font-semibold uppercase text-[color:var(--mp-header-accent)] sm:block">
                    Marketplace
                  </span>
                </span>
              </Link>

              <Link
                href="/policies/delivery-refunds"
                className="hidden items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-xs text-[color:var(--mp-header-muted)] transition hover:border-[color:var(--mp-header-border)] xl:flex"
              >
                <span aria-hidden="true" className="text-sm text-[color:var(--mp-header-accent)]">⚡</span>
                <span className="leading-tight">
                  <span className="block text-[0.65rem] text-[color:var(--mp-header-muted)]">
                    {t.mp.header.deliverLabel}
                  </span>
                  <span className="block font-bold text-[color:var(--mp-header-fg)]">{t.mp.header.deliverValue}</span>
                </span>
              </Link>
            </div>

            {/* Prominent Center Search Bar (Desktop >= lg) */}
            <div className="hidden min-w-0 flex-1 px-1 lg:block">
              <Omnibox enableGlobalShortcut />
            </div>

            {/* Right Commerce Shortcuts Cluster */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <div className="hidden items-center gap-1.5 2xl:flex">
                <LanguageToggle />
              </div>
              <ThemeToggle initialTheme={initialTheme} />

              {/* Account / Hello User */}
              <Link
                href="/account"
                data-testid="header-account"
                aria-label={t.nav.account}
                className="tap hidden rounded-md border border-transparent px-1.5 text-[color:var(--mp-header-fg)] transition hover:border-[color:var(--mp-header-border)] hover:bg-[color:var(--mp-header-hover)] lg:inline-flex lg:px-2.5 lg:py-1"
              >
                <span className="hidden text-start leading-tight lg:block">
                  <span className="block max-w-[8.5rem] truncate text-[0.68rem] text-[color:var(--mp-header-muted)]">
                    {helloLine}
                  </span>
                  <span className="block text-xs font-extrabold text-[color:var(--mp-header-fg)]">
                    {t.mp.header.accountAndLists}
                  </span>
                </span>
              </Link>

              {/* Orders Shortcut */}
              <Link
                href="/account/orders"
                className="hidden rounded-md border border-transparent px-2 py-1 text-start leading-tight text-[color:var(--mp-header-fg)] transition hover:border-[color:var(--mp-header-border)] hover:bg-[color:var(--mp-header-hover)] xl:block"
              >
                <span className="block text-[0.68rem] text-[color:var(--mp-header-muted)]">
                  {t.mp.header.returnsLabel}
                </span>
                <span className="block text-xs font-extrabold text-[color:var(--mp-header-fg)]">
                  {t.mp.header.ordersBold}
                </span>
              </Link>

              {/* Honest Preview Wallet Chip */}
              <Link
                href={addFundsHref}
                data-testid="wallet-chip"
                title={t.walletHub.heroNote}
                aria-label={`${t.walletHub.heroLabel}: ${formattedBalance} (${demoBadgeLabel})`}
                className="hidden min-h-10 items-center gap-1.5 rounded-md border border-[color:var(--mp-header-border)] bg-[color:var(--mp-header-chip)] px-2.5 py-1 text-xs text-[color:var(--mp-header-fg)] transition hover:border-[color:var(--mp-header-accent)] hover:bg-[color:var(--mp-header-hover)] md:inline-flex"
              >
                <span className="leading-tight">
                  <span className="flex items-center gap-1 text-[0.62rem] text-[color:var(--mp-header-muted)]">
                    <span>{t.mp.header.walletLabel}</span>
                    <span className="rounded bg-amber-400/20 px-1 text-[0.58rem] font-bold text-[color:var(--mp-header-accent)]">
                      {demoBadgeLabel}
                    </span>
                  </span>
                  <span className="block font-extrabold tabular-nums text-[color:var(--mp-header-fg)]">
                    {formattedBalance}
                  </span>
                </span>
              </Link>

              {/* Primary Add Funds CTA (>= 44x44 at every viewport including 320px) */}
              <Link
                href={addFundsHref}
                data-testid="header-add-funds"
                aria-label={addFundsLabel}
                title={t.walletHub.heroNote}
                className="btn-primary tap hidden shrink-0 px-2.5 py-2 text-xs sm:inline-flex sm:px-3"
              >
                <span aria-hidden="true" className="text-sm font-black leading-none">+</span>
                <span className="hidden whitespace-nowrap sm:inline">{addFundsLabel}</span>
              </Link>

              {/* Cart with Live Item Count */}
              <Link
                href="/cart"
                data-testid="header-cart"
                aria-label={fill(t.nav.cartAria, { count })}
                className="tap relative gap-1.5 rounded-md border border-transparent px-1.5 text-[color:var(--mp-header-fg)] transition hover:border-[color:var(--mp-header-border)] hover:bg-[color:var(--mp-header-hover)] sm:px-2.5"
              >
                <span className="relative inline-flex items-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 22 22"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className={`h-5 w-5 sm:h-6 sm:w-6 ${countPop ? "cart-icon-bump" : ""}`}
                  >
                    <path
                      d="M3 4h2.2l2.1 9.3a1.5 1.5 0 0 0 1.46 1.17h7.7a1.5 1.5 0 0 0 1.45-1.12L19.6 7H6.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="9.2" cy="18.2" r="1.25" fill="currentColor" />
                    <circle cx="16.2" cy="18.2" r="1.25" fill="currentColor" />
                  </svg>
                  <span
                    className={`-top-1.5 -end-1.5 absolute flex h-[1.15rem] min-w-[1.15rem] items-center justify-center rounded-full bg-amber-400 px-1 text-[0.65rem] font-black text-slate-950 tabular-nums ${
                      countPop ? "badge-pop" : ""
                    }`}
                  >
                    {count}
                  </span>
                </span>
                <span className="hidden text-xs font-extrabold text-[color:var(--mp-header-fg)] xl:inline">
                  {t.mp.header.cartLabel}
                </span>
              </Link>

              {/* All / Mobile Menu Button */}
              <button
                ref={toggleRef}
                type="button"
                data-testid="menu-toggle"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label={t.nav.menuToggle}
                aria-expanded={menuOpen}
                aria-controls="mobile-nav"
                className="tap rounded-md border border-[color:var(--mp-header-border)] bg-white/5 px-2 text-[color:var(--mp-header-fg)] transition hover:border-[color:var(--mp-header-border)] hover:bg-[color:var(--mp-header-hover)] 2xl:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  className="h-5 w-5"
                >
                  {menuOpen ? (
                    <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
                  ) : (
                    <path d="M3.25 5.5h13.5M3.25 10h13.5M3.25 14.5h13.5" strokeLinecap="round" />
                  )}
                </svg>
              </button>
            </div>
          </div>

          {/* Mobile & Tablet Dedicated Independent Search Row (< lg) */}
          <div className="shell pb-2 lg:hidden">
            <Omnibox />
          </div>
        </div>

        {/* Tier 2 — category & marketplace quick navigation bar */}
        <div className="mp-header-sub hidden border-t border-edge/60 sm:block">
          <div className="shell flex h-10 items-center justify-between gap-2">
            <nav aria-label={t.rail.label} className="rail-scroll min-w-0 flex-1 py-1 text-xs">
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 py-1 font-extrabold text-[color:var(--mp-header-fg)] transition hover:bg-[color:var(--mp-header-hover)]"
              >
                <span aria-hidden="true">☰</span>
                <span>{t.mp.nav.all}</span>
              </button>

              {rail.slice(1).map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 font-semibold whitespace-nowrap transition ${
                      "accent" in item && item.accent
                        ? "border border-amber-400/40 bg-amber-400/15 font-bold text-amber-200 hover:bg-amber-400/25"
                        : "hot" in item && item.hot
                          ? "font-bold text-[color:var(--mp-header-accent)] hover:bg-[color:var(--mp-header-hover)]"
                          : active
                            ? "bg-white/15 text-[color:var(--mp-header-fg)]"
                            : "text-[color:var(--mp-header-muted)] hover:bg-[color:var(--mp-header-hover)] hover:text-[color:var(--mp-header-fg)]"
                    }`}
                  >
                    {"hot" in item && item.hot && <span aria-hidden="true">🔥</span>}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="hidden shrink-0 items-center gap-1.5 lg:flex 2xl:hidden">
              <LanguageToggle />
              <ThemeToggle initialTheme={initialTheme} />
            </div>
          </div>
        </div>
      </header>
      {menuOpen && typeof document !== "undefined" ? createPortal(drawer, document.body) : null}
    </>
  );
}
