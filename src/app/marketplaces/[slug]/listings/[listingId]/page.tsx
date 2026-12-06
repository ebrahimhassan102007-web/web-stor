import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { getMarketplace, optionLabel, subcategoryLabel } from "@/lib/marketplaces";
import {
  advertiserRoleLabel,
  formatDisplayPhone,
  formatListingDate,
  formatListingPrice,
  formatLocation,
  listingSpecPairs,
  whatsappHref,
} from "@/lib/marketplace/listing-presentation";
import {
  getPublishedMarketplaceListing,
  isMarketplaceStorageReady,
  listRelatedPublishedListings,
} from "@/lib/marketplace/listing-store";
import { ListingCard } from "@/components/listing-card";
import { ListingGallery } from "@/components/listing-gallery";
import { ListingInquiryForm } from "@/components/listing-inquiry-form";
import { BreadcrumbNav } from "@/components/ui/marketplace";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; listingId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, listingId } = await params;
  const market = getMarketplace(slug);
  if (!market || !z.string().uuid().safeParse(listingId).success) {
    return { title: "E-VORA" };
  }
  const [{ locale }, ready] = await Promise.all([getI18n(), isMarketplaceStorageReady(db)]);
  if (!ready) return { title: locale === "ar" ? market.name : market.nameEn };
  const detail = await getPublishedMarketplaceListing(db, listingId, market.slug);
  if (!detail) return { title: locale === "ar" ? market.name : market.nameEn };
  return {
    title: `${detail.title} — ${locale === "ar" ? market.name : market.nameEn}`,
    description: detail.description.slice(0, 160),
  };
}

export default async function MarketplaceListingDetailPage({ params }: Props) {
  const { slug, listingId } = await params;
  const market = getMarketplace(slug);
  if (!market || !z.string().uuid().safeParse(listingId).success) notFound();

  const [{ locale, t }, ready] = await Promise.all([getI18n(), isMarketplaceStorageReady(db)]);
  if (!ready) notFound();

  const listing = await getPublishedMarketplaceListing(db, listingId, market.slug);
  if (!listing) notFound();

  const ar = locale === "ar";
  const related = await listRelatedPublishedListings(db, {
    hub: market.slug,
    category: listing.category,
    excludeId: listing.id,
    limit: 4,
  });

  const price = formatListingPrice(listing, locale);
  const location = formatLocation(listing, locale);
  const role = advertiserRoleLabel(listing.advertiserRole, locale);
  const categoryName = subcategoryLabel(market.slug, listing.category, locale);
  const periodLabel = optionLabel(market.pricePeriods, listing.pricePeriod, locale);
  const specs = listingSpecPairs(market.slug, listing.attributes, locale);
  const displayPhone = formatDisplayPhone(listing.contactPhone);

  return (
    <div className="shell py-5 sm:py-8 space-y-8">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: ar ? "المتاجر المتخصصة" : "Marketplaces", href: "/marketplaces" },
            { label: ar ? market.name : market.nameEn, href: `/marketplaces/${market.slug}` },
            { label: listing.title },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        <Link
          href={`/marketplaces/${market.slug}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
        >
          {ar ? `← العودة إلى ${market.name}` : `← Back to ${market.nameEn}`}
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        {/* Left / Main column: photos, description, full specifications */}
        <div className="space-y-6">
          <ListingGallery images={listing.images} title={listing.title} ar={ar} />

          <article className="mp-card p-5 sm:p-6 space-y-5">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="rounded-full px-3 py-1 font-extrabold text-white"
                  style={{ backgroundColor: market.accent }}
                >
                  {categoryName}
                </span>
                <span className="badge-green">{ar ? "منشور ومُراجَع" : "Published"}</span>
                <span className="text-muted">
                  {ar ? "تاريخ النشر:" : "Published:"} {formatListingDate(listing.publishedAt, locale)}
                </span>
              </div>

              <h1 className="mt-3 text-2xl font-black leading-tight text-foreground sm:text-3xl">
                {listing.title}
              </h1>
              <p className="mt-2 text-2xl font-black text-primary sm:text-3xl">{price}</p>
              <p className="mt-1.5 text-xs text-muted">
                {ar ? "الموقع:" : "Location:"} <strong className="text-foreground">{location}</strong> ·{" "}
                {ar ? "طريقة التسعير:" : "Pricing:"} {periodLabel}
              </p>
            </div>

            <div className="border-t border-edge pt-4">
              <h2 className="text-base font-black text-foreground">
                {ar ? "المواصفات الأساسية" : "Specifications"}
              </h2>
              <dl className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-lg border border-edge bg-raised/50 px-3.5 py-2.5 text-xs">
                  <dt className="text-muted">{ar ? "المتجر" : "Marketplace"}</dt>
                  <dd className="mt-0.5 font-extrabold text-foreground">
                    {ar ? market.name : market.nameEn}
                  </dd>
                </div>
                <div className="rounded-lg border border-edge bg-raised/50 px-3.5 py-2.5 text-xs">
                  <dt className="text-muted">{ar ? "التصنيف" : "Category"}</dt>
                  <dd className="mt-0.5 font-extrabold text-foreground">{categoryName}</dd>
                </div>
                {specs.map((spec) => (
                  <div
                    key={spec.key}
                    className="rounded-lg border border-edge bg-raised/50 px-3.5 py-2.5 text-xs"
                  >
                    <dt className="text-muted">{spec.label}</dt>
                    <dd className="mt-0.5 font-extrabold text-foreground">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="border-t border-edge pt-4">
              <h2 className="text-base font-black text-foreground">
                {ar ? "تفاصيل الإعلان" : "Description"}
              </h2>
              <p className="mt-2.5 whitespace-pre-line text-sm leading-7 text-foreground/90">
                {listing.description}
              </p>
            </div>
          </article>
        </div>

        {/* Right column: advertiser identity + allowed contact + inquiry form */}
        <aside className="space-y-4">
          <div className="mp-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-edge pb-4">
              <div>
                <p className="text-xs font-bold text-muted">{ar ? "المعلن" : "Advertiser"}</p>
                <h2 className="mt-1 text-lg font-black text-foreground">{listing.seller.storeName}</h2>
                <p className="mt-1 text-xs text-muted" dir="ltr">
                  @{listing.seller.storeSlug}
                </p>
              </div>
              <span
                className="rounded-full px-3 py-1 text-xs font-extrabold text-white"
                style={{ backgroundColor: market.accent }}
              >
                {role}
              </span>
            </div>

            <div className="space-y-2 text-xs text-muted">
              <p>
                ✓{" "}
                {ar
                  ? "بائع موثّق بالبريد والمصادقة الثنائية ومعتمد من إدارة E-VORA"
                  : "Email & 2FA verified seller approved by E-VORA"}
              </p>
              <p>
                ◈ {ar ? "النطاق:" : "Location:"} <strong className="text-foreground">{location}</strong>
              </p>
            </div>

            {/* Allowed direct contact channels */}
            <div className="space-y-2.5 pt-1">
              {listing.contactMethod === "phone" && displayPhone && (
                <a
                  href={`tel:+${listing.contactPhone}`}
                  className="btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm font-extrabold"
                >
                  <span>📞</span>
                  <span>{ar ? "اتصال مباشر:" : "Call seller:"}</span>
                  <span dir="ltr">{displayPhone}</span>
                </a>
              )}

              {listing.contactMethod === "whatsapp" && displayPhone && (
                <>
                  <a
                    href={whatsappHref(listing.contactPhone, listing.title, locale)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#168a53] px-4 py-3 text-sm font-extrabold text-white transition hover:bg-[#137446]"
                  >
                    <span>💬</span>
                    <span>{ar ? "تواصل عبر واتساب" : "Chat on WhatsApp"}</span>
                    <span dir="ltr">({displayPhone})</span>
                  </a>
                  <a
                    href={`tel:+${listing.contactPhone}`}
                    className="btn-secondary flex w-full items-center justify-center gap-2 py-2.5 text-xs font-bold"
                  >
                    <span>📞</span>
                    <span dir="ltr">{displayPhone}</span>
                  </a>
                </>
              )}

              {listing.contactMethod === "platform-inbox" && (
                <p className="rounded-lg border border-edge bg-raised/60 px-3 py-2 text-xs font-semibold text-muted">
                  {ar
                    ? "اختار المعلن التواصل عبر رسائل المنصة فقط. أرسل بياناتك من النموذج التالي وسيصله فورًا في لوحة البائع."
                    : "The advertiser enabled on-platform inquiries only. Send your request below."}
                </p>
              )}
            </div>
          </div>

          <div className="mp-card p-5 space-y-3">
            <h2 className="text-base font-black text-foreground">
              {ar ? "أرسل طلبًا أو استفسارًا للمعلن" : "Send a direct inquiry"}
            </h2>
            <p className="text-xs leading-5 text-muted">
              {ar
                ? "لا تُنشر بياناتك للعامة؛ يراها صاحب هذا الإعلان فقط ليتواصل معك."
                : "Your contact details are visible only to this listing's owner."}
            </p>
            <ListingInquiryForm listingId={listing.id} listingTitle={listing.title} />
          </div>

          <div className="rounded-xl border border-edge bg-raised/60 p-4 text-xs leading-6 text-muted">
            {ar
              ? "إرشاد أمان: لا ترسل أي كلمة مرور لحسابات الألعاب (في الشحن يكفي رقم الـ ID)، وعاين العقار أو السيارة أو الجهاز قبل أي تحويل مالي."
              : "Safety tip: Never share game account passwords (Player ID only for top-ups), and inspect properties, cars or electronics before transferring funds."}
          </div>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="space-y-4 pt-4">
          <div className="flex items-center justify-between border-b border-edge pb-2">
            <h2 className="text-lg font-black text-foreground">
              {ar ? `إعلانات مشابهة في ${market.name}` : `Similar in ${market.nameEn}`}
            </h2>
            <Link
              href={`/marketplaces/${market.slug}?category=${encodeURIComponent(listing.category)}`}
              className="text-xs font-bold text-primary hover:underline"
            >
              {ar ? "عرض المزيد" : "See more"}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((item) => (
              <ListingCard key={item.id} listing={item} locale={locale} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
