import type { Metadata } from "next";
import {
  getActivePublicPromos,
  getCategoriesWithCounts,
  getFilteredProducts,
  type ProductFilters as Filters,
} from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";
import { Reveal } from "@/components/reveal";
import {
  ProductCatalogToolbar,
  ProductFiltersSidebar,
} from "@/components/product-filters";
import { CompareProductsTray, RecentlyViewedShelf } from "@/components/shopper-lists";
import { BreadcrumbNav, EmptyStateBox } from "@/components/ui/marketplace";
import { getI18n } from "@/lib/i18n/server";
import { fill, locName } from "@/lib/i18n/dictionary";
import { canonicalMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t.meta.productsTitle,
    description: t.meta.productsDescription,
    ...canonicalMetadata("/products"),
  };
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Filters>;
}) {
  const params = await searchParams;
  const [categories, { rows, applied }, promos, { locale, t }] = await Promise.all([
    getCategoriesWithCounts(),
    getFilteredProducts(params),
    getActivePublicPromos(),
    getI18n(),
  ]);

  const activeCat = categories.find((c) => c.slug === applied.category);
  const topPromoCode = promos[0]?.code;

  const breadcrumbItems = [
    { label: t.nav.home, href: "/" },
    { label: t.nav.products, href: activeCat ? "/products" : undefined },
    ...(activeCat ? [{ label: locName(activeCat, locale) }] : []),
  ];

  return (
    <div className="shell py-5 sm:py-7">
      <BreadcrumbNav items={breadcrumbItems} ariaLabel={t.a11y.breadcrumb} />

      <div className="mb-3 sm:mb-4">
        <h1 className="text-lg font-extrabold tracking-tight sm:text-2xl">
          {activeCat
            ? locName(activeCat, locale)
            : applied.q
              ? `${t.nav.products}: “${applied.q}”`
              : applied.deals
                ? t.mp.home.todaysDeals
                : `${t.products.allTitle} ${t.products.allAccent}`}
        </h1>
        <p className="mt-0.5 text-xs text-muted">
          {fill(
            rows.length === 1 ? t.products.countOne : t.products.count,
            { count: rows.length },
          )}
          {applied.q ? ` ${fill(t.products.matching, { q: applied.q })}` : ""}
        </p>
      </div>

      {/* Two-Column Marketplace Catalog Layout: Left Facets Sidebar + Right Results */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Desktop Facets Sidebar */}
        <aside
          aria-label={t.mp.catalog.sidebarTitle}
          className="mp-card hidden p-4 lg:sticky lg:top-28 lg:col-span-3 lg:block"
        >
          <ProductFiltersSidebar categories={categories} applied={applied} />
        </aside>

        {/* Right Main Listing Area */}
        <div className="min-w-0 lg:col-span-9">
          <ProductCatalogToolbar
            categories={categories}
            applied={applied}
            resultCount={rows.length}
          />

          {/* Client Product Comparison Tray (visible when shopper selects >= 1 item) */}
          <CompareProductsTray />

          {rows.length === 0 ? (
            <EmptyStateBox
              icon="🔎"
              title={t.products.emptyTitle}
              description={t.products.emptyText}
              actionHref="/products"
              actionLabel={t.filters.clear}
            />
          ) : applied.view === "list" ? (
            <Reveal className="space-y-3">
              {rows.map(({ product, categoryName, categoryNameAr }) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  categoryName={categoryName}
                  categoryNameAr={categoryNameAr}
                  dealCode={topPromoCode}
                  layout="list"
                />
              ))}
            </Reveal>
          ) : (
            <Reveal className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
              {rows.map(({ product, categoryName, categoryNameAr }) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  categoryName={categoryName}
                  categoryNameAr={categoryNameAr}
                  dealCode={topPromoCode}
                />
              ))}
            </Reveal>
          )}

          <RecentlyViewedShelf />
        </div>
      </div>
    </div>
  );
}
