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
    <footer className="mt-10 border-t border-edge bg-card text-sm text-muted">
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="mp-header-sub block w-full py-2 text-center text-xs font-semibold text-[color:var(--mp-header-fg)] transition hover:brightness-110"
      >
        ↑ {locale === "ar" ? "العودة للأعلى" : "Back to top"}
      </button>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-[1fr_2fr] sm:items-start">
          <Link href="/" className="inline-flex items-center gap-2 self-start">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-primary to-primary-dim text-sm font-black text-white">
              E
            </span>
            <span className="text-base font-black text-foreground">E-Vora</span>
          </Link>

          <nav aria-label={locale === "ar" ? "روابط الموقع" : "Site links"} className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
            <div className="space-y-2">
              <h3 className="font-bold text-foreground">{t.footer.shop}</h3>
              <Link className="block hover:text-primary" href="/products">{t.footer.allProducts}</Link>
              <Link className="block hover:text-primary" href="/offers">{t.mp.nav.deals}</Link>
              {categories.slice(0, 4).map((category) => (
                <Link
                  key={category.slug}
                  className="block hover:text-primary"
                  href={`/products?category=${category.slug}`}
                >
                  <span aria-hidden="true" className="me-1">{category.icon}</span>
                  {locale === "ar" && category.nameAr ? category.nameAr : category.name}
                </Link>
              ))}
              <Link className="block hover:text-primary" href="/products?sort=newest">{t.mp.nav.newArrivals}</Link>
              <Link className="block hover:text-primary" href="/seller">{t.mp.nav.sellOnEvora}</Link>
            </div>

            <div className="space-y-2">
              <h3 className="font-bold text-foreground">{info.heading}</h3>
              <Link className="block hover:text-primary" href="/about">{info.about}</Link>
              <Link className="block hover:text-primary" href="/faq">{info.faq}</Link>
              <Link className="block hover:text-primary" href="/contact">{info.contact}</Link>
              <Link className="block hover:text-primary" href="/support-bot">{t.mp.nav.support}</Link>
            </div>

            <div className="space-y-2">
              <h3 className="font-bold text-foreground">{t.footer.trust}</h3>
              <Link className="block hover:text-primary" href="/policies/privacy">{info.privacy}</Link>
              <Link className="block hover:text-primary" href="/policies/terms">{info.terms}</Link>
              <Link className="block hover:text-primary" href="/policies/delivery-refunds">{info.deliveryRefunds}</Link>
              <Link className="block hover:text-primary" href="/account">{t.nav.account}</Link>
              <Link className="block hover:text-primary" href="/account/orders">{t.mp.orders.centerTitle}</Link>
            </div>
          </nav>
        </div>

        <div className="mt-6 border-t border-edge pt-4 text-center text-xs text-muted">
          {fill(t.footer.copyright, { year })}
        </div>
      </div>
    </footer>
  );
}
