"use client";

import Link from "next/link";
import { fill } from "@/lib/i18n/dictionary";
import { staticPages } from "@/lib/i18n/static-pages";
import { useI18n } from "./locale-provider";

type FooterCategory = { slug: string; name: string; nameAr: string | null; icon: string | null };

export function Footer({ categories = [] }: { categories?: FooterCategory[] }) {
  const { locale, t } = useI18n();
  const info = staticPages[locale].footerLinks;
  const year = new Date().getFullYear();

  return (
    <footer className="mt-16 border-t border-edge bg-card text-sm text-muted">
      {/* Back to top bar (Amazon marketplace pattern) */}
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="mp-header-sub block w-full py-2.5 text-center text-xs font-bold text-[color:var(--mp-header-fg)] transition hover:brightness-110"
      >
        ↑ E-Vora Marketplace
      </button>

      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-primary to-primary-dim text-sm font-black text-white">
                E
              </span>
              <span className="text-base font-black text-foreground">E-Vora</span>
              <span className="badge-champagne">{t.footer.statusMono}</span>
            </div>
            <p className="mt-3 max-w-sm text-xs leading-relaxed text-muted">{t.footer.tagline}</p>

            <div className="mt-4 flex flex-wrap gap-1.5 text-[0.7rem]">
              <span className="badge-neutral">🔒 CSRF + Nonce CSP</span>
              <span className="badge-neutral">🛡️ AES-256-GCM Vault</span>
              <span className="badge-neutral">⚖️ Escrow Protection</span>
            </div>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              {t.footer.shop}
            </h3>
            <ul className="mt-3 space-y-2 text-xs">
              <li>
                <Link href="/products" className="transition hover:text-primary hover:underline">
                  {t.footer.allProducts}
                </Link>
              </li>
              <li>
                <Link href="/offers" className="transition hover:text-primary hover:underline">
                  {t.mp.nav.deals}
                </Link>
              </li>
              <li>
                <Link href="/markets" className="transition hover:text-primary hover:underline">
                  {locale === "ar" ? "الأسواق الثمانية" : "All eight markets"}
                </Link>
              </li>
              {/* Real departments only: every entry comes from the catalogue. */}
              {categories.slice(0, 4).map((category) => (
                <li key={category.slug}>
                  <Link
                    href={`/products?category=${category.slug}`}
                    className="transition hover:text-primary hover:underline"
                  >
                    <span aria-hidden="true" className="me-1">{category.icon}</span>
                    {locale === "ar" && category.nameAr ? category.nameAr : category.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/products?sort=newest" className="transition hover:text-primary hover:underline">
                  {t.mp.nav.newArrivals}
                </Link>
              </li>
              <li>
                <Link href="/seller" className="transition hover:text-primary hover:underline">
                  {t.mp.nav.sellOnEvora}
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              {info.heading}
            </h3>
            <ul className="mt-3 space-y-2 text-xs">
              <li>
                <Link href="/about" className="transition hover:text-primary hover:underline">
                  {info.about}
                </Link>
              </li>
              <li>
                <Link href="/faq" className="transition hover:text-primary hover:underline">
                  {info.faq}
                </Link>
              </li>
              <li>
                <Link href="/contact" className="transition hover:text-primary hover:underline">
                  {info.contact}
                </Link>
              </li>
              <li>
                <Link href="/support-bot" className="transition hover:text-primary hover:underline">
                  {t.mp.nav.support}
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              {t.footer.trust}
            </h3>
            <ul className="mt-3 space-y-2 text-xs">
              <li>
                <Link href="/policies/privacy" className="transition hover:text-primary hover:underline">
                  {info.privacy}
                </Link>
              </li>
              <li>
                <Link href="/policies/terms" className="transition hover:text-primary hover:underline">
                  {info.terms}
                </Link>
              </li>
              <li>
                <Link href="/policies/delivery-refunds" className="transition hover:text-primary hover:underline">
                  {info.deliveryRefunds}
                </Link>
              </li>
              <li>
                <Link href="/account" className="transition hover:text-primary hover:underline">
                  {t.nav.account}
                </Link>
              </li>
              <li>
                <Link href="/account/orders" className="transition hover:text-primary hover:underline">
                  {t.mp.orders.centerTitle}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-edge pt-5 text-xs text-muted sm:flex-row sm:items-center">
          <p>{fill(t.footer.copyright, { year })}</p>
          <p className="text-[0.72rem]">{t.footer.operational}</p>
        </div>
      </div>
    </footer>
  );
}
