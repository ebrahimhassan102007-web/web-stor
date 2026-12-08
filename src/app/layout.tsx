import type { Metadata } from "next";
import { headers } from "next/headers";
// Self-hosted fonts (no external font CDN requests — privacy by default).
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/cairo"; // Arabic (used when lang="ar")
import "./globals.css";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { FooterVisibility } from "@/components/footer-visibility";
import { DawnStage } from "@/components/dawn-stage";
import { CartProvider } from "@/components/cart-provider";
import { LocaleProvider } from "@/components/locale-provider";
import { getI18n, getTheme } from "@/lib/i18n/server";
import { getCategories } from "@/lib/catalog";
import { dirFor } from "@/lib/i18n/dictionary";
import {
  buildWebsiteStructuredData,
  getSiteOrigin,
  serializeJsonLd,
} from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getI18n();
  const ogLocale = locale === "ar" ? "ar_EG" : "en_US";
  const siteOrigin = getSiteOrigin();
  return {
    ...(siteOrigin ? { metadataBase: new URL(siteOrigin) } : {}),
    applicationName: "E-Vora",
    title: {
      default: t.meta.title,
      template: "%s · E-Vora",
    },
    description: t.meta.description,
    openGraph: {
      type: "website",
      siteName: "E-Vora",
      title: t.meta.title,
      description: t.meta.description,
      locale: ogLocale,
    },
    twitter: {
      card: "summary",
      title: t.meta.title,
      description: t.meta.description,
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [{ locale, t }, theme, requestHeaders, categories] = await Promise.all([
    getI18n(),
    getTheme(),
    headers(),
    getCategories(),
  ]);
  // The navigation is built from the live catalogue, so a link can never point
  // at a department that does not exist.
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const siteOrigin = getSiteOrigin();
  const websiteStructuredData = siteOrigin
    ? buildWebsiteStructuredData(siteOrigin)
    : null;

  return (
    <html
      lang={locale}
      dir={dirFor(locale)}
      data-theme={theme}
    >
      <body
        className={`${GeistSans.variable} ${GeistMono.variable} min-h-screen antialiased flex flex-col`}
      >
        {/* Ambient dawn light: fixed, non-interactive, GPU-only motion. */}
        <DawnStage />
        {nonce && websiteStructuredData && (
          <script
            nonce={nonce}
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd(websiteStructuredData),
            }}
          />
        )}
        {/* Without JavaScript the scroll-reveal wrappers must stay visible. */}
        <noscript>
          <style>{`.reveal,.rise-in{opacity:1!important;transform:none!important}`}</style>
        </noscript>
        <LocaleProvider locale={locale} dict={t}>
          <CartProvider>
            <Header initialTheme={theme} navCategories={categories} />
            <main className="flex-1">{children}</main>
            <FooterVisibility><Footer categories={categories} /></FooterVisibility>
          </CartProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
