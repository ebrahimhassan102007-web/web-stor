import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { marketplaces, type MarketplaceSlug } from "@/lib/marketplaces";
import {
  countPublishedListingsByHub,
  isMarketplaceStorageReady,
} from "@/lib/marketplace/listing-store";
import { BreadcrumbNav } from "@/components/ui/marketplace";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return locale === "ar"
    ? {
        title: "متاجر E-VORA المتخصصة في مصر",
        description:
          "منظومة متاجر مصرية متخصصة في شحن الألعاب والعقارات والإلكترونيات والأثاث والسيارات والخدمات والأزياء والمنتجات الرقمية.",
      }
    : {
        title: "E-VORA National Specialist Marketplaces",
        description:
          "Egyptian specialist marketplaces for gaming top-ups, homes, electronics, furniture, motors, services, fashion and digital products.",
      };
}

export default async function MarketplacesPage() {
  const { locale, t } = await getI18n();
  const ar = locale === "ar";
  const storageReady = await isMarketplaceStorageReady(db);
  const counts: Record<MarketplaceSlug, number> = storageReady
    ? await countPublishedListingsByHub(db)
    : (Object.fromEntries(marketplaces.map((m) => [m.slug, 0])) as Record<MarketplaceSlug, number>);

  const totalLive = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return (
    <div className="min-h-screen">
      <div className="shell pt-4">
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: ar ? "متاجرنا المتخصصة" : "Specialist marketplaces" },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />
      </div>

      {/* Hero */}
      <section className="shell pt-2 pb-10">
        <div className="mp-card relative overflow-hidden bg-gradient-to-br from-[#0f172a] via-[#17233b] to-[#111c33] p-6 text-white sm:p-10">
          <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
            <div>
              <p className="inline-flex rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-bold text-cyan-200">
                {ar
                  ? "سوق واحد • 8 متاجر متخصصة • 27 محافظة مصرية"
                  : "One platform • 8 specialist hubs • All 27 Egyptian governorates"}
              </p>
              <h1 className="mt-4 text-3xl font-black leading-tight sm:text-5xl">
                {ar ? (
                  <>
                    كل سوق له مكانه.
                    <br />
                    <span className="text-cyan-300">وكل بائع له فرصته في مصر.</span>
                  </>
                ) : (
                  <>
                    Eight specialist hubs.
                    <br />
                    <span className="text-cyan-300">Built for buyers and sellers across Egypt.</span>
                  </>
                )}
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-200 sm:text-base">
                {ar
                  ? "تصفح الإعلانات المنشورة والمراجعة لكل مجال بفلاتر حقيقية حسب المحافظة والمواصفات، أو أضف إعلانك كبائع أو مالك أو وسيط بعد التحقق."
                  : "Browse moderated listings across Egypt with vertical-specific filters and governorate coverage, or publish your own offer as a verified seller, owner or broker."}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href="#all-markets"
                  className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-[#101a31] transition hover:bg-cyan-100"
                >
                  {ar ? "اكتشف المتاجر الثمانية" : "Explore all 8 hubs"}
                </a>
                <Link
                  href="/seller#new-listing"
                  className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 px-5 py-3 text-sm font-extrabold text-white transition hover:bg-white/20"
                >
                  {ar ? "+ أضف إعلانك الآن" : "+ Post your listing"}
                </Link>
              </div>
              <div className="mt-6 flex flex-wrap gap-5 text-xs font-semibold text-slate-300">
                <span>◈ {ar ? "8 أسواق متخصصة" : "8 vertical hubs"}</span>
                <span>◈ {ar ? "27 محافظة مصرية" : "27 governorates"}</span>
                <span>
                  ◈{" "}
                  {ar
                    ? `${totalLive} إعلان منشور ومُراجَع`
                    : `${totalLive} published moderated listings`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {marketplaces.slice(0, 4).map((market, index) => (
                <Link
                  key={market.slug}
                  href={`/marketplaces/${market.slug}`}
                  className={`group rounded-2xl border border-white/15 bg-white/10 p-2.5 backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/15 ${
                    index % 2 === 1 ? "sm:mt-5" : ""
                  }`}
                >
                  <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-white">
                    <Image
                      src={market.image}
                      alt={ar ? market.eyebrow : market.eyebrowEn}
                      fill
                      sizes="(max-width: 768px) 45vw, 240px"
                      className="object-cover transition duration-300 group-hover:scale-105"
                    />
                  </div>
                  <p className="px-1 pt-2 text-xs font-extrabold sm:text-sm">
                    {ar ? market.name : market.nameEn}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Grid of all 8 hubs */}
      <section id="all-markets" className="shell scroll-mt-28 pb-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-edge pb-3">
          <div>
            <p className="eyebrow">{ar ? "اختر السوق المناسب" : "Choose a vertical"}</p>
            <h2 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">
              {ar ? "منظومة متاجر E-VORA في مصر" : "E-VORA specialist marketplaces"}
            </h2>
          </div>
          <Link href="/seller#hubs" className="btn-secondary text-xs sm:text-sm">
            {ar ? "تسجيل كبائع / وسيط" : "Seller / broker setup"}
          </Link>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {marketplaces.map((market) => {
            const count = counts[market.slug] ?? 0;
            return (
              <Link
                key={market.slug}
                href={`/marketplaces/${market.slug}`}
                className="mp-card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:border-primary/40"
              >
                <div className="relative aspect-[5/4] overflow-hidden bg-raised">
                  <Image
                    src={market.image}
                    alt={ar ? market.eyebrow : market.eyebrowEn}
                    fill
                    sizes="(max-width: 768px) 90vw, (max-width: 1200px) 45vw, 280px"
                    className="object-cover transition duration-300 group-hover:scale-105"
                  />
                  <span className="absolute top-3 rounded-full bg-card/95 px-3 py-1 text-xs font-extrabold text-foreground shadow-sm ltr:left-3 rtl:right-3">
                    {ar ? market.eyebrow : market.eyebrowEn}
                  </span>
                  <span
                    className="absolute bottom-3 rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold text-white ltr:right-3 rtl:left-3"
                    style={{ backgroundColor: market.accent }}
                  >
                    {count > 0
                      ? ar
                        ? `${count} إعلان`
                        : `${count} live`
                      : ar
                        ? "مفتوح للنشر"
                        : "Open for listings"}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-5">
                  <h3 className="text-lg font-black text-foreground">{ar ? market.name : market.nameEn}</h3>
                  <p className="mt-2 line-clamp-3 text-xs leading-6 text-muted sm:text-sm">
                    {ar ? market.description : market.descriptionEn}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(ar ? market.tags : market.tagsEn).slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-edge bg-raised/70 px-2 py-0.5 text-[0.7rem] text-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <div
                    className="mt-auto flex items-center justify-between border-t border-edge pt-3 text-xs font-extrabold sm:text-sm"
                    style={{ color: market.accent }}
                  >
                    <span>{ar ? "تصفح المتجر والفلاتر" : "Browse listings & filters"}</span>
                    <span aria-hidden="true">{ar ? "←" : "→"}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Honest Seller CTA */}
      <section className="shell pb-16">
        <div className="mp-card p-6 sm:p-10">
          <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <p className="eyebrow">{ar ? "مساحة لأصحاب الأعمال والوسطاء" : "For sellers, owners & brokers"}</p>
              <h2 className="mt-1.5 text-2xl font-black sm:text-3xl">
                {ar
                  ? "اعرض منتجك أو عقارك أو خدمتك عبر لوحة البائع الموحّدة"
                  : "Publish your product, property or service from Seller Central"}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-7 text-muted">
                {ar
                  ? "يختار البائع المتجر أو المتاجر التي يعمل بها، ويرفع صورًا أصلية مضغوطة وتفاصيل السعر والمحافظة ووسيلة التواصل، ثم يُراجع الإعلان قبل ظهوره للعملاء."
                  : "Pick one or more specialist hubs, upload real photos (automatically compressed and stripped of metadata), set price, Egyptian location and allowed contact channel, and submit for moderation."}
              </p>
            </div>
            <Link href="/seller" className="btn-primary px-6 py-3.5 text-sm font-extrabold">
              {ar ? "افتح لوحة البائع" : "Open Seller Central"}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
