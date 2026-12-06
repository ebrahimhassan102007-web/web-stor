import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, categories, orderItems, orders, products as productsTable } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { formatCents } from "@/lib/money";
import { sellerPayoutLedger } from "@/lib/marketplace/payout-policy";
import { loadSellerContext } from "@/lib/marketplace/seller-session";
import {
  countSellerVaultStock,
  listSellerProducts,
  loadSellerPayoutOrders,
} from "@/lib/marketplace/seller-store";
import { SELLER_GATE_KEYS } from "@/lib/marketplace/seller-gate";
import { getMarketplace, type AdvertiserRole, type MarketplaceSlug } from "@/lib/marketplaces";
import {
  isMarketplaceStorageReady,
  listListingImageMeta,
  listSellerHubs,
  listSellerMarketplaceInquiries,
  listSellerMarketplaceListings,
} from "@/lib/marketplace/listing-store";
import { SellerApplyForm } from "@/components/seller-apply-form";
import {
  SellerListingsManager,
  type SellerHubSelectionView,
  type SellerInquiryView,
  type SellerListingItem,
} from "@/components/seller-listings-manager";
import {
  SellerWorkspace,
  type SellerOrderLineView,
} from "@/components/seller-workspace";
import { BreadcrumbNav } from "@/components/ui/marketplace";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: `${t.mp.seller.centralTitle} — ${t.seller.title}`,
    description: t.seller.subtitle,
    robots: { index: false, follow: false },
  };
}

export default async function SellerPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, t }, context, params] = await Promise.all([
    getI18n(),
    loadSellerContext(),
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>),
  ]);
  if (!context) redirect("/login?next=%2Fseller");
  const ar = locale === "ar";
  const { seller, gates } = context;
  const rawHub = Array.isArray(params.hub) ? params.hub[0] : params.hub;
  const requestedHub = getMarketplace(rawHub)?.slug;

  const statusLabel = !seller
    ? ""
    : seller.status === "approved"
      ? t.seller.statusApproved
      : seller.status === "pending"
        ? t.seller.statusPending
        : seller.status === "rejected"
          ? t.seller.statusRejected
          : t.seller.statusSuspended;

  let products: Awaited<ReturnType<typeof listSellerProducts>> = [];
  let categoryRows: { id: number; name: string; nameAr: string }[] = [];
  let ledger: ReturnType<typeof sellerPayoutLedger> | null = null;
  let settledOrders = 0;
  let vaultStock = 0;
  let recentLines: SellerOrderLineView[] = [];
  let hubStorageReady = false;
  let sellerHubs: SellerHubSelectionView[] = [];
  let sellerListings: SellerListingItem[] = [];
  let sellerInquiries: SellerInquiryView[] = [];

  if (seller) {
    hubStorageReady = await isMarketplaceStorageReady(db);
    const [productRows, payoutOrders, allCategories, sealedCodes, orderLineRows, hubsRows, listingRows, inquiryRows] =
      await Promise.all([
        listSellerProducts(db, seller.id),
        loadSellerPayoutOrders(db, seller.id),
        db
          .select({
            id: categories.id,
            name: categories.name,
            nameAr: categories.nameAr,
          })
          .from(categories)
          .orderBy(asc(categories.id)),
        countSellerVaultStock(db, seller.id),
        db
          .select({
            orderNumber: orders.orderNumber,
            orderStatus: orders.status,
            createdAt: orders.createdAt,
            productName: orderItems.productName,
            productNameAr: orderItems.productNameAr,
            quantity: orderItems.quantity,
            unitPriceCents: orderItems.unitPriceCents,
          })
          .from(orderItems)
          .innerJoin(orders, eq(orderItems.orderId, orders.id))
          .innerJoin(productsTable, eq(orderItems.productId, productsTable.id))
          .where(
            and(
              eq(productsTable.sellerId, seller.id),
              inArray(orders.status, [
                "paid",
                "fulfilled",
                "completed",
                "cancelled",
                "refunded",
              ]),
            ),
          )
          .orderBy(desc(orders.createdAt))
          .limit(20),
        hubStorageReady ? listSellerHubs(db, seller.id) : Promise.resolve([]),
        hubStorageReady ? listSellerMarketplaceListings(db, seller.id) : Promise.resolve([]),
        hubStorageReady ? listSellerMarketplaceInquiries(db, seller.id) : Promise.resolve([]),
      ]);

    const imageEntries = await Promise.all(
      listingRows.map(async (row) => [row.listing.id, await listListingImageMeta(db, row.listing.id)] as const),
    );
    const imagesByListing = new Map(imageEntries);

    sellerHubs = hubsRows.map((h) => ({
      marketplaceSlug: h.marketplaceSlug as MarketplaceSlug,
      advertiserRole: h.advertiserRole as AdvertiserRole,
    }));
    sellerListings = listingRows.map((row) => ({
      id: row.listing.id,
      marketplaceSlug: row.listing.marketplaceSlug,
      category: row.listing.category,
      title: row.listing.title,
      description: row.listing.description,
      priceType: row.listing.priceType,
      priceEgp: row.listing.priceEgp,
      pricePeriod: row.listing.pricePeriod,
      governorate: row.listing.governorate,
      city: row.listing.city,
      area: row.listing.area,
      advertiserRole: row.listing.advertiserRole,
      contactMethod: row.listing.contactMethod,
      contactPhone: row.listing.contactPhone,
      attributes: (row.listing.attributes ?? {}) as Record<string, unknown>,
      status: row.listing.status,
      moderationReason: row.listing.moderationReason,
      updatedAtIso: row.listing.updatedAt.toISOString(),
      images: imagesByListing.get(row.listing.id) ?? [],
    }));
    sellerInquiries = inquiryRows.map((q) => ({
      id: q.id,
      listingId: q.listingId,
      listingTitle: q.listingTitle,
      senderName: q.senderName,
      contactValue: q.contactValue,
      preferredContact: q.preferredContact,
      message: q.message,
      status: q.status,
      createdAtIso: q.createdAt.toISOString(),
    }));

    products = productRows;
    categoryRows = allCategories;
    ledger = sellerPayoutLedger(payoutOrders);
    settledOrders = payoutOrders.length;
    vaultStock = sealedCodes;
    recentLines = orderLineRows.map((r, idx) => ({
      key: `${r.orderNumber}-${idx}`,
      orderNumber: r.orderNumber,
      status: r.orderStatus,
      createdAtIso: r.createdAt.toISOString(),
      productName: ar && r.productNameAr ? r.productNameAr : r.productName,
      quantity: r.quantity,
      lineTotalCents: r.unitPriceCents * r.quantity,
    }));
  }

  const stepLinks: Record<string, string> = {
    email: "/account",
    "two-factor": "/account#security",
    approval: "/seller",
  };
  const stepHints: Record<string, string> = {
    email: t.sellerKpi.fixEmail,
    "two-factor": t.sellerKpi.fixTwoFactor,
    approval: t.sellerKpi.fixApproved,
  };
  const stepLabels: Record<string, string> = {
    email: t.sellerKpi.stepEmail,
    "two-factor": t.sellerKpi.stepTwoFactor,
    approval: t.sellerKpi.stepApproved,
  };

  const gateChecks = SELLER_GATE_KEYS.map((key) => ({
    key,
    label: stepLabels[key],
    ok: gates.checks.find((check) => check.key === key)?.ok ?? false,
    hint: stepHints[key],
    href: stepLinks[key],
  }));
  const completedCount = gateChecks.filter((c) => c.ok).length + (gates.ready ? 1 : 0);

  const activeListingsCount = products.filter((p) => p.isActive).length;
  const totalListedStock = products.reduce((sum, p) => sum + p.stock, 0);

  const ribbonKpis = ledger
    ? [
        {
          label: t.mp.seller.kpiTotalSales,
          value: formatCents(ledger.grossSalesCents, locale),
          tone: "text-foreground",
        },
        {
          label: t.mp.seller.kpiEarnings,
          value: formatCents(ledger.payoutEligibleCents, locale),
          tone: "text-success",
        },
        {
          label: t.mp.seller.kpiPendingPayout,
          value: formatCents(ledger.escrowHeldCents, locale),
          tone: "text-champagne",
        },
        {
          label: t.mp.seller.kpiOrders,
          value: String(settledOrders),
          tone: "text-foreground",
        },
        {
          label: t.mp.seller.kpiInventory,
          value: String(vaultStock),
          tone: "text-foreground",
        },
      ]
    : [];

  const categoryMap = new Map(
    categoryRows.map((c) => [c.id, ar ? c.nameAr : c.name]),
  );

  return (
    <div className="shell py-5 sm:py-7 space-y-6">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.account, href: "/account" },
            { label: t.mp.seller.centralTitle },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        {/* Seller Central Top Bar */}
        <div className="mp-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="badge-champagne">🏪 {t.mp.seller.centralTitle}</span>
              {seller && (
                <span
                  className={
                    seller.status === "approved" ? "badge-green" : "badge-neutral"
                  }
                >
                  {statusLabel}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
              {seller ? seller.storeName : t.seller.title}
            </h1>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              {t.seller.subtitle} · {t.seller.privateNote}
            </p>
          </div>

          {seller && (
            <div className="rounded-lg border border-edge bg-raised/60 px-3.5 py-2 text-xs">
              <span className="block text-[0.65rem] font-bold uppercase text-muted">
                {t.seller.storeSlug}
              </span>
              <span className="font-mono font-bold text-foreground" dir="ltr">
                /{seller.storeSlug}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ================================================================ */}
      {/* TOP EXECUTIVE KPI RIBBON (lg:grid-cols-5)                        */}
      {/* ================================================================ */}
      {seller && ledger && (
        <section aria-label={t.sellerKpi.ribbonTitle}>
          <div className="stagger grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {ribbonKpis.map((kpi, index) => (
              <div
                key={kpi.label}
                className="kpi-tile"
                style={{ "--i": index } as React.CSSProperties}
              >
                <p className="text-[0.68rem] font-bold uppercase tracking-wide text-muted">
                  {kpi.label}
                </p>
                <strong
                  className={`mt-1.5 block text-xl font-black sm:text-2xl ${kpi.tone}`}
                >
                  {kpi.value}
                </strong>
              </div>
            ))}
          </div>
          {seller.payoutBlockedAt !== null && (
            <div className="mt-3 rounded-lg border border-primary/35 bg-primary/10 px-4 py-2.5 text-xs font-bold text-primary">
              ⚠ {t.seller.payoutBlocked}
            </div>
          )}
        </section>
      )}

      {/* ================================================================ */}
      {/* 4-STEP SELLER SECURITY GATES PROGRESSION (Requirement 13)        */}
      {/* Email verification -> 2FA -> Seller approval -> Ready to sell    */}
      {/* ================================================================ */}
      <section aria-label={t.sellerKpi.readiness} className="mp-card p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold sm:text-lg">{t.sellerKpi.readiness}</h2>
            <p className="text-xs text-muted">
              {gates.ready ? t.seller.ready : t.seller.notReady}
            </p>
          </div>
          <span className={gates.ready ? "badge-green" : "badge-champagne"} dir="ltr">
            {completedCount}/4
          </span>
        </div>

        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {gateChecks.map((step, index) => (
            <li
              key={step.key}
              className={`rounded-lg border p-3.5 text-xs ${
                step.ok
                  ? "border-success/35 bg-success/[0.07]"
                  : "border-primary/30 bg-primary/[0.04]"
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.7rem] font-extrabold ${
                    step.ok ? "bg-success text-white" : "bg-primary text-white"
                  }`}
                >
                  {step.ok ? "✓" : index + 1}
                </span>
                <span className="font-extrabold text-foreground">{step.label}</span>
              </div>
              {step.ok ? (
                <p className="mt-2 text-[0.7rem] font-semibold text-success">
                  {ar ? "مكتمل ✓" : "Verified ✓"}
                </p>
              ) : (
                <Link
                  href={step.href}
                  className="mt-2 inline-flex items-center gap-1 font-bold text-primary hover:underline"
                >
                  <span>{step.hint}</span>
                  <span aria-hidden="true">{ar ? "←" : "→"}</span>
                </Link>
              )}
            </li>
          ))}

          {/* Step 4: Ready to Sell */}
          <li
            className={`rounded-lg border p-3.5 text-xs ${
              gates.ready
                ? "border-success/40 bg-success/10"
                : "border-edge bg-raised/50 text-muted"
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.7rem] font-extrabold ${
                  gates.ready
                    ? "bg-success text-white"
                    : "border border-edge bg-card text-muted"
                }`}
              >
                {gates.ready ? "✓" : 4}
              </span>
              <span className="font-extrabold text-foreground">
                {t.mp.seller.gateReadyStep}
              </span>
            </div>
            <p className="mt-2 text-[0.7rem] font-semibold">
              {gates.ready
                ? t.mp.seller.gateReadyHint
                : ar
                  ? "بانتظار استكمال الخطوات السابقة"
                  : "Unlocks when steps 1–3 complete"}
            </p>
          </li>
        </ol>

        {/* Explicit Missing Requirements Callout when unready */}
        {!gates.ready && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/[0.08] p-3.5 text-xs">
            <p className="font-extrabold text-foreground">{t.mp.seller.gateMissingTitle}</p>
            <p className="mt-1 font-semibold text-primary">
              → {ar ? gates.blockerAr : gates.blockerEn}
            </p>
          </div>
        )}
      </section>

      {/* ================================================================ */}
      {/* SELLER APPLICATION OR FULL SELLER CENTRAL WORKSPACE              */}
      {/* ================================================================ */}
      {!seller ? (
        <section className="mp-card p-5 sm:p-7">
          <h2 className="text-lg font-extrabold">{t.seller.applyTitle}</h2>
          <p className="mt-1 text-xs text-muted sm:text-sm">{t.seller.applySubtitle}</p>
          <div className="mt-5">
            <SellerApplyForm />
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          <SellerListingsManager
            storageReady={hubStorageReady}
            canPublish={gates.ready}
            defaultPhone={seller.phone ?? ""}
            defaultRole={
              seller.businessType === "owner" || seller.businessType === "broker"
                ? seller.businessType
                : "seller"
            }
            initialHub={requestedHub}
            initialSelectedHubs={sellerHubs}
            initialListings={sellerListings}
            initialInquiries={sellerInquiries}
          />
          <SellerWorkspace
          products={products.map((product) => ({
            id: product.id,
            slug: product.slug,
            name: ar && product.nameAr ? product.nameAr : product.name,
            categoryName: categoryMap.get(product.categoryId) ?? "—",
            priceCents: product.priceCents,
            stock: product.stock,
            isActive: product.isActive,
          }))}
          categories={categoryRows.map((category) => ({
            id: category.id,
            name: ar && category.nameAr ? category.nameAr : category.name,
          }))}
          performance={{
            settledOrders,
            grossCents: ledger?.grossSalesCents ?? 0,
            commissionCents: ledger?.commissionCents ?? 0,
            escrowCents: ledger?.escrowHeldCents ?? 0,
            eligibleCents: ledger?.payoutEligibleCents ?? 0,
            vaultStock,
            totalProducts: products.length,
            activeListings: activeListingsCount,
            totalListedStock,
          }}
          recentOrders={recentLines}
          storeInfo={{
            storeName: seller.storeName,
            storeSlug: seller.storeSlug,
            storeDescription: seller.storeDescription ?? "",
            country: seller.country,
            statusLabel,
            payoutBlocked: seller.payoutBlockedAt !== null,
          }}
          gateChecks={gateChecks.map((g) => ({
            key: g.key,
            label: g.label,
            ok: g.ok,
            hint: g.hint,
            href: g.href,
          }))}
          canPublish={gates.ready}
        />
        </div>
      )}
    </div>
  );
}
