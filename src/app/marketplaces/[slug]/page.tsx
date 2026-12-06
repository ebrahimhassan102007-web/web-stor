import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import {
  ADVERTISER_ROLE_OPTIONS,
  EGYPT_GOVERNORATES,
  NATIONWIDE_OPTION,
  getMarketplace,
  governorateLabel,
  marketplaces,
  subcategoryLabel,
} from "@/lib/marketplaces";
import {
  LISTING_SORTS,
  hasActiveFilters,
  parseListingSearch,
  searchToQueryEntries,
  type RawSearchParams,
} from "@/lib/marketplace/listing-search";
import {
  isMarketplaceStorageReady,
  searchPublishedMarketplaceListings,
} from "@/lib/marketplace/listing-store";
import { ListingCard } from "@/components/listing-card";
import { BreadcrumbNav } from "@/components/ui/marketplace";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawSearchParams>;
};

export function generateStaticParams() {
  return marketplaces.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [{ locale }, market] = await Promise.all([getI18n(), Promise.resolve(getMarketplace(slug))]);
  if (!market) return { title: "E-VORA" };
  return {
    title: locale === "ar" ? market.name : market.nameEn,
    description: locale === "ar" ? market.description : market.descriptionEn,
  };
}

function buildPageHref(baseEntries: Array<[string, string]>, page: number): string {
  const sp = new URLSearchParams();
  for (const [k, v] of baseEntries) {
    if (k !== "page") sp.set(k, v);
  }
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `?${qs}` : "?";
}

export default async function MarketplaceHubPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const market = getMarketplace(slug);
  if (!market) notFound();

  const [rawParams, { locale, t }, storageReady] = await Promise.all([
    searchParams,
    getI18n(),
    isMarketplaceStorageReady(db),
  ]);
  const ar = locale === "ar";
  const search = parseListingSearch(market.slug, rawParams);
  const filtered = hasActiveFilters(search);

  const results = storageReady
    ? await searchPublishedMarketplaceListings(db, search)
    : {
        rows: [],
        total: 0,
        page: 1,
        pageSize: 12,
        totalPages: 1,
        categoryFacets: [],
        governorateFacets: [],
        attributeFacets: {},
      };

  const categoryCounts = new Map(results.categoryFacets.map((f) => [f.value, f.count]));
  const govCounts = new Map(results.governorateFacets.map((f) => [f.value, f.count]));
  const queryEntries = searchToQueryEntries(search);

  const governorateChoices = market.allowNationwideLocation
    ? [NATIONWIDE_OPTION, ...EGYPT_GOVERNORATES]
    : EGYPT_GOVERNORATES;

  const sortLabels: Record<(typeof LISTING_SORTS)[number], string> = {
    newest: ar ? "الأحدث نشرًا" : "Newest first",
    "price-asc": ar ? "الأقل سعرًا" : "Lowest price",
    "price-desc": ar ? "الأعلى سعرًا" : "Highest price",
  };

  return (
    <div className="min-h-screen pb-16">
      {/* Compact Vertical Hero */}
      <section className="border-b border-edge bg-[#101a31] text-white">
        <div className="shell py-6 sm:py-8">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <Link href="/marketplaces" className="font-bold hover:text-white">
              {ar ? "← كل المتاجر المتخصصة" : "← All specialist marketplaces"}
            </Link>
            <span>
              {storageReady
                ? ar
                  ? `${results.total} إعلان مطابق`
                  : `${results.total} matching listing(s)`
                : ar
                  ? "جاهز لاستقبال الإعلانات بعد الترحيل"
                  : "Awaiting listing storage migration"}
            </span>
          </div>

          <div className="mt-5 grid gap-6 md:grid-cols-[1.2fr_0.8fr] md:items-center">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide" style={{ color: market.accent }}>
                {ar ? market.eyebrow : market.eyebrowEn} · {ar ? market.name : market.nameEn}
              </p>
              <h1 className="mt-2 text-2xl font-black leading-tight sm:text-4xl">
                {ar ? market.title : market.titleEn}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-200">
                {ar ? market.description : market.descriptionEn}
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link
                  href={`/seller?hub=${market.slug}#new-listing`}
                  className="inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-extrabold text-white shadow transition hover:opacity-95"
                  style={{ backgroundColor: market.accent }}
                >
                  {ar ? `+ أضف إعلانك في ${market.shortAr}` : `+ Post in ${market.shortEn}`}
                </Link>
                <a
                  href="#listings-results"
                  className="inline-flex items-center justify-center rounded-xl border border-white/25 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/10"
                >
                  {ar ? "تصفح الإعلانات" : "Browse listings"}
                </a>
              </div>
            </div>

            <div className="relative mx-auto aspect-[16/10] w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-white shadow-xl">
              <Image
                src={market.image}
                alt={ar ? market.eyebrow : market.eyebrowEn}
                fill
                priority
                sizes="(max-width: 768px) 90vw, 440px"
                className="object-cover"
              />
            </div>
          </div>

          {/* Quick subcategory pills */}
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href={`/marketplaces/${market.slug}`}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                !search.category
                  ? "bg-white text-[#101a31]"
                  : "border border-white/20 bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {ar ? "كل التصنيفات" : "All categories"}
            </Link>
            {market.categories.map((cat) => {
              const cnt = categoryCounts.get(cat.value);
              const active = search.category === cat.value;
              return (
                <Link
                  key={cat.value}
                  href={`/marketplaces/${market.slug}?category=${encodeURIComponent(cat.value)}`}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-white text-[#101a31]"
                      : "border border-white/20 bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  {cat[locale]}
                  {typeof cnt === "number" && cnt > 0 ? ` (${cnt})` : ""}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <div className="shell pt-5">
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: ar ? "المتاجر المتخصصة" : "Marketplaces", href: "/marketplaces" },
            { label: ar ? market.name : market.nameEn },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />
      </div>

      {/* Main Search + Filters + Results Grid */}
      <section
        id="listings-results"
        className="shell scroll-mt-28 grid gap-6 lg:grid-cols-[290px_1fr] lg:items-start"
      >
        {/* Filter Sidebar */}
        <aside className="mp-card p-4 sm:p-5">
          <div className="flex items-center justify-between border-b border-edge pb-3">
            <h2 className="text-sm font-black uppercase tracking-wide text-foreground">
              {ar ? "البحث والفلاتر" : "Search & filters"}
            </h2>
            {filtered && (
              <Link
                href={`/marketplaces/${market.slug}`}
                className="text-xs font-bold text-primary hover:underline"
              >
                {ar ? "مسح الكل" : "Clear all"}
              </Link>
            )}
          </div>

          <form method="GET" action={`/marketplaces/${market.slug}`} className="mt-4 space-y-4">
            <div>
              <label htmlFor="hub-q" className="mb-1 block text-xs font-bold">
                {ar ? "بحث بالكلمات" : "Keyword search"}
              </label>
              <input
                id="hub-q"
                name="q"
                type="search"
                defaultValue={search.q}
                placeholder={ar ? "ابحث في العنوان أو المواصفات أو المدينة..." : "Title, spec, city..."}
                className="input-dark text-xs"
              />
            </div>

            <div>
              <label htmlFor="hub-category" className="mb-1 block text-xs font-bold">
                {ar ? "التصنيف" : "Category"}
              </label>
              <select
                id="hub-category"
                name="category"
                defaultValue={search.category}
                className="input-dark text-xs"
              >
                <option value="">{ar ? "الكل" : "All"}</option>
                {market.categories.map((c) => {
                  const cnt = categoryCounts.get(c.value);
                  return (
                    <option key={c.value} value={c.value}>
                      {c[locale]}
                      {typeof cnt === "number" && cnt > 0 ? ` (${cnt})` : ""}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <div>
                <label htmlFor="hub-gov" className="mb-1 block text-xs font-bold">
                  {ar ? "المحافظة" : "Governorate"}
                </label>
                <select
                  id="hub-gov"
                  name="governorate"
                  defaultValue={search.governorate}
                  className="input-dark text-xs"
                >
                  <option value="">{ar ? "كل المحافظات" : "All governorates"}</option>
                  {governorateChoices.map((g) => {
                    const cnt = govCounts.get(g.value);
                    return (
                      <option key={g.value} value={g.value}>
                        {g[locale]}
                        {typeof cnt === "number" && cnt > 0 ? ` (${cnt})` : ""}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label htmlFor="hub-city" className="mb-1 block text-xs font-bold">
                  {ar ? "المدينة أو المنطقة" : "City / district"}
                </label>
                <input
                  id="hub-city"
                  name="city"
                  type="text"
                  defaultValue={search.city}
                  placeholder={ar ? "مثال: المعادي، سموحة..." : "e.g. Maadi, Smouha..."}
                  className="input-dark text-xs"
                />
              </div>
            </div>

            <div>
              <span className="mb-1 block text-xs font-bold">{ar ? "السعر (ج.م)" : "Price (EGP)"}</span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  name="minPrice"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  defaultValue={search.minPrice ?? ""}
                  placeholder={ar ? "من" : "Min"}
                  aria-label={ar ? "السعر من" : "Minimum price"}
                  className="input-dark text-xs"
                />
                <input
                  name="maxPrice"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  defaultValue={search.maxPrice ?? ""}
                  placeholder={ar ? "إلى" : "Max"}
                  aria-label={ar ? "السعر إلى" : "Maximum price"}
                  className="input-dark text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="hub-role" className="mb-1 block text-xs font-bold">
                {ar ? "صفة المعلن" : "Advertiser role"}
              </label>
              <select
                id="hub-role"
                name="role"
                defaultValue={search.role ?? ""}
                className="input-dark text-xs"
              >
                <option value="">{ar ? "الكل" : "All"}</option>
                {ADVERTISER_ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r[locale]}
                  </option>
                ))}
              </select>
            </div>

            {/* Vertical-specific attribute filters */}
            <div className="space-y-3 border-t border-edge pt-3">
              <p className="text-[0.72rem] font-black uppercase tracking-wide text-muted">
                {ar ? `مواصفات ${market.shortAr}` : `${market.shortEn} filters`}
              </p>

              {market.attributes
                .filter((field) => field.filter !== undefined)
                .map((field) => {
                  if (field.type === "select" && field.options) {
                    const facetMap = new Map(
                      (results.attributeFacets[field.key] ?? []).map((f) => [f.value, f.count]),
                    );
                    return (
                      <div key={field.key}>
                        <label htmlFor={`attr-${field.key}`} className="mb-1 block text-xs font-bold">
                          {field[locale]}
                        </label>
                        <select
                          id={`attr-${field.key}`}
                          name={field.key}
                          defaultValue={search.attrEq[field.key] ?? ""}
                          className="input-dark text-xs"
                        >
                          <option value="">{ar ? "الكل" : "Any"}</option>
                          {field.options.map((opt) => {
                            const cnt = facetMap.get(opt.value);
                            return (
                              <option key={opt.value} value={opt.value}>
                                {opt[locale]}
                                {typeof cnt === "number" && cnt > 0 ? ` (${cnt})` : ""}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    );
                  }

                  if (field.type === "boolean") {
                    const current =
                      search.attrBool[field.key] === true
                        ? "true"
                        : search.attrBool[field.key] === false
                          ? "false"
                          : "";
                    return (
                      <div key={field.key}>
                        <label htmlFor={`attr-${field.key}`} className="mb-1 block text-xs font-bold">
                          {field[locale]}
                        </label>
                        <select
                          id={`attr-${field.key}`}
                          name={field.key}
                          defaultValue={current}
                          className="input-dark text-xs"
                        >
                          <option value="">{ar ? "الكل" : "Any"}</option>
                          <option value="true">{ar ? "نعم" : "Yes"}</option>
                          <option value="false">{ar ? "لا" : "No"}</option>
                        </select>
                      </div>
                    );
                  }

                  if (field.type === "int" && field.filter === "select") {
                    return (
                      <div key={field.key}>
                        <label htmlFor={`attr-${field.key}`} className="mb-1 block text-xs font-bold">
                          {field[locale]}
                        </label>
                        <input
                          id={`attr-${field.key}`}
                          name={field.key}
                          type="number"
                          min={field.min}
                          max={field.max}
                          inputMode="numeric"
                          defaultValue={search.attrMin[field.key] ?? ""}
                          placeholder={ar ? "العدد" : "Exact"}
                          className="input-dark text-xs"
                        />
                      </div>
                    );
                  }

                  if (field.type === "int" && field.filter === "range") {
                    return (
                      <div key={field.key}>
                        <span className="mb-1 block text-xs font-bold">
                          {field[locale]}
                          {field[ar ? "unitAr" : "unitEn"] ? ` (${field[ar ? "unitAr" : "unitEn"]})` : ""}
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            name={`min_${field.key}`}
                            type="number"
                            min={field.min}
                            max={field.max}
                            inputMode="numeric"
                            defaultValue={search.attrMin[field.key] ?? ""}
                            placeholder={ar ? "من" : "Min"}
                            aria-label={`${field[locale]} ${ar ? "من" : "min"}`}
                            className="input-dark text-xs"
                          />
                          <input
                            name={`max_${field.key}`}
                            type="number"
                            min={field.min}
                            max={field.max}
                            inputMode="numeric"
                            defaultValue={search.attrMax[field.key] ?? ""}
                            placeholder={ar ? "إلى" : "Max"}
                            aria-label={`${field[locale]} ${ar ? "إلى" : "max"}`}
                            className="input-dark text-xs"
                          />
                        </div>
                      </div>
                    );
                  }

                  if (field.type === "text") {
                    return (
                      <div key={field.key}>
                        <label htmlFor={`attr-${field.key}`} className="mb-1 block text-xs font-bold">
                          {field[locale]}
                        </label>
                        <input
                          id={`attr-${field.key}`}
                          name={field.key}
                          type="text"
                          maxLength={field.maxLength}
                          defaultValue={search.attrText[field.key] ?? ""}
                          className="input-dark text-xs"
                        />
                      </div>
                    );
                  }
                  return null;
                })}
            </div>

            <div>
              <label htmlFor="hub-sort" className="mb-1 block text-xs font-bold">
                {ar ? "ترتيب النتائج" : "Sort order"}
              </label>
              <select
                id="hub-sort"
                name="sort"
                defaultValue={search.sort}
                className="input-dark text-xs"
              >
                {LISTING_SORTS.map((s) => (
                  <option key={s} value={s}>
                    {sortLabels[s]}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="btn-primary w-full py-2.5 text-xs font-extrabold"
              style={{ backgroundColor: market.accent }}
            >
              {ar ? "تطبيق البحث والفلاتر" : "Apply search & filters"}
            </button>
          </form>
        </aside>

        {/* Results Panel */}
        <div className="space-y-4">
          <div className="mp-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="font-extrabold">
                {ar
                  ? `${results.total} إعلان متاح`
                  : `${results.total} available listing(s)`}
              </strong>
              {search.category && (
                <span className="badge-neutral">
                  {subcategoryLabel(market.slug, search.category, locale)}
                </span>
              )}
              {search.governorate && (
                <span className="badge-neutral">
                  {governorateLabel(search.governorate, locale)}
                </span>
              )}
            </div>
            <Link
              href={`/seller?hub=${market.slug}#new-listing`}
              className="font-extrabold text-primary hover:underline"
            >
              {ar ? "+ أضف إعلانًا في هذا المتجر" : "+ Post in this hub"}
            </Link>
          </div>

          {!storageReady && (
            <div className="mp-card border-amber-500/35 bg-amber-500/[0.08] p-4 text-xs leading-6 text-foreground sm:text-sm">
              {ar
                ? "تنبيه تقني: جداول الإعلانات الجديدة جاهزة في ملف الهجرة الموثّق (0012) ولم تُطبَّق على قاعدة هذه البيئة بعد، لذا لا تُعرض أي إعلانات تجريبية أو وهمية."
                : "Notice: listing storage migration (0012) has not been applied to this preview database yet. No fake or sample listings are shown."}
            </div>
          )}

          {results.rows.length === 0 ? (
            <div className="mp-card p-6 sm:p-10">
              <div className="mx-auto max-w-xl text-center">
                <p className="text-3xl" aria-hidden="true">
                  📭
                </p>
                <h2 className="mt-3 text-xl font-black text-foreground">
                  {filtered
                    ? ar
                      ? "لا توجد إعلانات مطابقة لهذه الفلاتر حاليًا"
                      : "No listings match these filters right now"
                    : ar
                      ? `لا توجد إعلانات منشورة بعد في ${market.name}`
                      : `No published listings yet in ${market.nameEn}`}
                </h2>
                <p className="mt-2 text-sm leading-7 text-muted">
                  {filtered
                    ? ar
                      ? "جرّب توسيع المحافظة أو السعر أو إزالة أحد الفلاتر، أو كن أول من يضيف عرضًا بهذه المواصفات."
                      : "Try broadening the governorate, price range or attributes, or post the first matching listing."
                    : ar
                      ? "لا تعرض E-VORA إعلانات أو بائعين وهميين. كل إعلان هنا يضيفه بائع أو مالك أو وسيط حقيقي بعد المراجعة والموافقة."
                      : "E-VORA never fabricates listings or sellers. Every offer here is submitted by a real seller, owner or broker and reviewed before publication."}
                </p>

                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  {filtered && (
                    <Link href={`/marketplaces/${market.slug}`} className="btn-secondary">
                      {ar ? "عرض كل إعلانات المتجر" : "Reset filters"}
                    </Link>
                  )}
                  <Link
                    href={`/seller?hub=${market.slug}#new-listing`}
                    className="btn-primary"
                    style={{ backgroundColor: market.accent }}
                  >
                    {ar ? "+ أضف أول إعلان حقيقي" : "+ Post a real listing"}
                  </Link>
                </div>

                {/* Honest domain guide even while empty */}
                <div className="mt-8 grid gap-4 border-t border-edge pt-6 text-start sm:grid-cols-2">
                  <div className="rounded-xl border border-edge bg-raised/50 p-4">
                    <h3 className="text-xs font-black uppercase tracking-wide text-muted">
                      {ar ? "ما الذي يمكنك عرضه هنا؟" : "What belongs here"}
                    </h3>
                    <ul className="mt-2.5 space-y-1.5 text-xs font-semibold text-foreground">
                      {market.categories.map((cat) => (
                        <li key={cat.value}>
                          <span className="me-1.5" style={{ color: market.accent }}>
                            ✦
                          </span>
                          {cat[locale]}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-edge bg-raised/50 p-4">
                    <h3 className="text-xs font-black uppercase tracking-wide text-muted">
                      {ar ? "كيف تنشر إعلانك؟" : "How publishing works"}
                    </h3>
                    <ol className="mt-2.5 space-y-1.5 text-xs text-muted">
                      {(ar ? market.howItWorks : market.howItWorksEn).map((step, idx) => (
                        <li key={step}>
                          <strong className="me-1.5 text-foreground">{idx + 1}.</strong>
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {results.rows.map((listing) => (
                  <ListingCard key={listing.id} listing={listing} locale={locale} />
                ))}
              </div>

              {results.totalPages > 1 && (
                <nav
                  aria-label={ar ? "ترقيم صفحات الإعلانات" : "Listings pagination"}
                  className="mp-card flex items-center justify-between px-4 py-3 text-xs font-bold"
                >
                  <span>
                    {ar
                      ? `صفحة ${results.page} من ${results.totalPages}`
                      : `Page ${results.page} of ${results.totalPages}`}
                  </span>
                  <div className="flex gap-2">
                    {results.page > 1 && (
                      <Link
                        href={buildPageHref(queryEntries, results.page - 1)}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        {ar ? "السابق" : "Previous"}
                      </Link>
                    )}
                    {results.page < results.totalPages && (
                      <Link
                        href={buildPageHref(queryEntries, results.page + 1)}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        {ar ? "التالي" : "Next"}
                      </Link>
                    )}
                  </div>
                </nav>
              )}
            </>
          )}

          {/* Neutral marketplace disclaimer */}
          <p className="rounded-xl border border-edge bg-raised/60 p-3.5 text-xs leading-6 text-muted">
            {ar
              ? "ملاحظة: الأسعار والمواصفات والتوافر يحددها المعلن الفعلي. تأكد من المعاينة أو الاتفاق الواضح قبل الدفع المباشر خارج خدمات المنصة الرقمية."
              : "Disclaimer: Prices, specifications and availability are declared by the advertiser. Inspect items or verify deliverables clearly before paying outside E-VORA digital products."}
          </p>
        </div>
      </section>
    </div>
  );
}
