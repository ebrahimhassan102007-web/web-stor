import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import { getI18n } from "@/lib/i18n/server";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { AccountNav } from "@/components/account-nav";
import { db, fulfillmentVault, orders, orderItems, orderDisputes } from "@/lib/db";
import { OrderDeliveryReveal } from "@/components/order-delivery-reveal";
import { OrderDisputeForm, VaultShredButton } from "@/components/order-vault-actions";
import { BreadcrumbNav, EmptyStateBox } from "@/components/ui/marketplace";
import { DISPUTE_STATUS_COPY, type DisputeStatus } from "@/lib/marketplace/dispute-copy";
import { formatCents } from "@/lib/money";
import { openOrderItemFulfilment } from "@/lib/security/record-pii";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getI18n();
  return {
    title: locale === "ar" ? t.mp.orders.centerTitle : "Your Orders",
    robots: { index: false, follow: false },
  };
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const [{ locale, t }, user, params] = await Promise.all([
    getI18n(),
    getCurrentAccountUser(),
    searchParams,
  ]);
  if (!user) redirect("/login?next=%2Faccount%2Forders");
  const ar = locale === "ar";
  const statusFilter = ["all", "fulfilled", "pending", "cancelled"].includes(params.status ?? "")
    ? (params.status as "all" | "fulfilled" | "pending" | "cancelled")
    : "all";

  // Owner-scoped strictly by session user.id (S-08).
  const rows = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      createdAt: orders.createdAt,
      totalCents: orders.totalCents,
      productName: orderItems.productName,
      productNameAr: orderItems.productNameAr,
      quantity: orderItems.quantity,
      unitPriceCents: orderItems.unitPriceCents,
      orderItemId: orderItems.id,
      productId: orderItems.productId,
      deliveryInfo: orderItems.deliveryInfo,
      deliveryInfoCiphertext: orderItems.deliveryInfoCiphertext,
      fulfillmentTarget: orderItems.fulfillmentTarget,
      fulfillmentTargetCiphertext: orderItems.fulfillmentTargetCiphertext,
    })
    .from(orders)
    .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(100);

  const grouped = new Map<
    string,
    {
      id: string;
      orderNumber: string;
      status: string;
      createdAt: Date;
      totalCents: number;
      items: {
        id: number;
        name: string;
        quantity: number;
        unitPriceCents: number;
        target: { type: string; value: string } | null;
        hasCode: boolean;
      }[];
    }
  >();

  for (const row of rows) {
    let order = grouped.get(row.orderId);
    if (!order) {
      order = {
        id: row.orderId,
        orderNumber: row.orderNumber,
        status: row.status,
        createdAt: row.createdAt,
        totalCents: row.totalCents,
        items: [],
      };
      grouped.set(row.orderId, order);
    }
    if (row.productName && row.orderItemId !== null && row.productId !== null) {
      const fulfilment = openOrderItemFulfilment({
        orderId: row.orderId,
        productId: row.productId,
        deliveryInfo: row.deliveryInfo,
        deliveryInfoCiphertext: row.deliveryInfoCiphertext,
        fulfillmentTarget: row.fulfillmentTarget,
        fulfillmentTargetCiphertext: row.fulfillmentTargetCiphertext,
      });
      order.items.push({
        id: row.orderItemId,
        name: ar && row.productNameAr ? row.productNameAr : row.productName,
        quantity: row.quantity ?? 0,
        unitPriceCents: row.unitPriceCents ?? 0,
        target: fulfilment.fulfillmentTarget,
        hasCode: false,
      });
    }
  }

  const orderItemIds = [...grouped.values()].flatMap((order) =>
    order.items.map((item) => item.id),
  );
  const vaultMetadata = orderItemIds.length
    ? await db
        .select({
          orderItemId: fulfillmentVault.orderItemId,
          revealedAt: fulfillmentVault.revealedAt,
          shreddedAt: fulfillmentVault.shreddedAt,
        })
        .from(fulfillmentVault)
        .where(inArray(fulfillmentVault.orderItemId, orderItemIds))
    : [];

  const codedItems = new Set(
    vaultMetadata
      .filter((row) => row.revealedAt === null)
      .map((row) => row.orderItemId)
      .filter((id): id is number => id !== null),
  );
  for (const order of grouped.values()) {
    for (const item of order.items) item.hasCode = codedItems.has(item.id);
  }

  const revealedOrders = new Set<string>();
  const shreddedOrders = new Set<string>();
  for (const row of vaultMetadata) {
    if (row.orderItemId === null) continue;
    for (const order of grouped.values()) {
      if (!order.items.some((item) => item.id === row.orderItemId)) continue;
      if (row.revealedAt !== null) revealedOrders.add(order.id);
      if (row.shreddedAt !== null) shreddedOrders.add(order.id);
    }
  }

  const orderIds = [...grouped.keys()];
  const disputeRows = orderIds.length
    ? await db
        .select({ orderId: orderDisputes.orderId, status: orderDisputes.status })
        .from(orderDisputes)
        .where(inArray(orderDisputes.orderId, orderIds))
    : [];
  const disputesByOrder = new Map(disputeRows.map((row) => [row.orderId, row.status]));

  const allPurchases = [...grouped.values()];
  const purchases = allPurchases.filter((order) => {
    if (statusFilter === "fulfilled") {
      return ["paid", "confirmed", "fulfilled", "completed"].includes(order.status);
    }
    if (statusFilter === "pending") {
      return order.status === "pending" || order.status === "demo";
    }
    if (statusFilter === "cancelled") {
      return order.status === "cancelled";
    }
    return true;
  });

  const dateFormat = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const statusMeta = (status: string) => {
    switch (status) {
      case "confirmed":
        return { label: t.ordersHub.statusConfirmed, tone: "badge-green" };
      case "fulfilled":
        return { label: t.ordersHub.statusFulfilled, tone: "badge-green" };
      case "cancelled":
        return { label: t.ordersHub.statusCancelled, tone: "badge-red" };
      case "paid":
        return { label: t.ordersHub.statusPaid, tone: "badge-champagne" };
      default:
        return { label: t.ordersHub.statusPending, tone: "badge-neutral" };
    }
  };

  const deliveryStatusLabel = (order: (typeof allPurchases)[number]) => {
    if (shreddedOrders.has(order.id)) return `🧨 ${t.mp.orders.deliveryShredded}`;
    if (revealedOrders.has(order.id)) return `🔓 ${t.mp.orders.deliveryRevealed}`;
    if (order.items.some((i) => i.hasCode)) return `🔐 ${t.mp.orders.deliveryVaultReady}`;
    if (["paid", "fulfilled", "confirmed"].includes(order.status)) {
      return `⚡ ${t.mp.orders.deliveryStandard}`;
    }
    return `ⓘ ${t.mp.orders.deliveryDemo}`;
  };

  const filterTabs = [
    { key: "all", label: t.mp.orders.filterAll, count: allPurchases.length },
    {
      key: "fulfilled",
      label: t.mp.orders.filterFulfilled,
      count: allPurchases.filter((o) =>
        ["paid", "confirmed", "fulfilled", "completed"].includes(o.status),
      ).length,
    },
    {
      key: "pending",
      label: t.mp.orders.filterPending,
      count: allPurchases.filter((o) => o.status === "pending" || o.status === "demo").length,
    },
    {
      key: "cancelled",
      label: t.mp.orders.filterCancelled,
      count: allPurchases.filter((o) => o.status === "cancelled").length,
    },
  ] as const;

  return (
    <div className="shell py-5 sm:py-7 space-y-5">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.account, href: "/account" },
            { label: t.mp.orders.centerTitle },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {t.mp.orders.centerTitle}
            </h1>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              {ar
                ? "استعرض طلباتك واكشف الأكواد الرقمية المشفرة أو افتح نزاعاً لحماية حقك."
                : "Track your orders, reveal split-key encrypted vault codes, or open a buyer-protection dispute."}
            </p>
          </div>
          <Link href="/products" className="btn-secondary min-h-9 px-3.5 py-1.5 text-xs">
            {t.cart.browse}
          </Link>
        </div>
      </div>

      <AccountNav locale={locale} active="/account/orders" />

      {/* Amazon Order Center Filter Tabs */}
      <div className="rail-scroll border-b border-edge pb-2">
        {filterTabs.map((tab) => {
          const active = statusFilter === tab.key;
          const href =
            tab.key === "all" ? "/account/orders" : `/account/orders?status=${tab.key}`;
          return (
            <Link
              key={tab.key}
              href={href}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? "bg-primary text-white"
                  : "bg-card text-muted border border-edge hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 text-[0.65rem] tabular-nums ${
                  active ? "bg-primary text-white" : "bg-raised text-muted"
                }`}
              >
                {tab.count}
              </span>
            </Link>
          );
        })}
      </div>

      {purchases.length ? (
        <div className="stagger space-y-4">
          {purchases.map((order, orderIndex) => {
            const status = statusMeta(order.status);
            return (
              <section
                key={order.orderNumber}
                className="mp-card overflow-hidden"
                style={{ "--i": Math.min(orderIndex, 5) } as React.CSSProperties}
              >
                {/* Amazon-Style Gray Order Header Strip */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-edge bg-raised/70 px-4 py-3 text-xs sm:px-5">
                  <div className="flex flex-wrap items-center gap-5">
                    <div>
                      <span className="block text-[0.65rem] font-bold uppercase text-muted">
                        {t.mp.orders.orderPlaced}
                      </span>
                      <span className="font-semibold text-foreground">
                        {dateFormat.format(order.createdAt)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[0.65rem] font-bold uppercase text-muted">
                        {t.ordersHub.total}
                      </span>
                      <span className="font-extrabold tabular-nums text-foreground">
                        {formatCents(order.totalCents, locale)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[0.65rem] font-bold uppercase text-muted">
                        {t.mp.orders.deliveryStatus}
                      </span>
                      <span className="font-semibold text-foreground">
                        {deliveryStatusLabel(order)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-bold text-foreground">
                      #{order.orderNumber}
                    </span>
                    <span className={status.tone}>{status.label}</span>
                  </div>
                </div>

                {/* Order Line Items & Vault Controls */}
                <div className="p-4 sm:p-5 space-y-4">
                  <ul className="divide-y divide-edge">
                    {order.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs sm:text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-foreground">
                            {item.name}{" "}
                            <span className="font-normal text-muted">× {item.quantity}</span>
                          </p>
                          {item.target && (
                            <p
                              className="mt-0.5 text-xs text-muted"
                              dir={item.target.type === "activation-email" ? "ltr" : undefined}
                            >
                              {item.target.type === "player-id"
                                ? t.success.playerIdLabel
                                : item.target.type === "region"
                                  ? t.success.regionLabel
                                  : t.product.activationEmailLabel}{" "}
                              <bdi className="font-mono">{item.target.value}</bdi>
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-extrabold tabular-nums">
                            {formatCents(item.unitPriceCents * item.quantity, locale)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* One-time Vault Code Reveal */}
                  {order.items.some((item) => item.hasCode) &&
                    ["paid", "fulfilled", "completed"].includes(order.status) && (
                      <OrderDeliveryReveal orderId={order.id} />
                    )}

                  {revealedOrders.has(order.id) && !shreddedOrders.has(order.id) && (
                    <div>
                      <VaultShredButton orderId={order.id} />
                    </div>
                  )}

                  {shreddedOrders.has(order.id) && (
                    <p className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-raised/60 px-3 py-2 text-xs text-muted">
                      <span aria-hidden="true">🧨</span>
                      {t.ordersHub.shredded} —{" "}
                      {ar
                        ? "تم إتلاف الكود نهائياً بعد استلامه."
                        : "the delivered code was permanently destroyed after you received it."}
                    </p>
                  )}

                  {/* Buyer Protection Dispute Controls */}
                  {["paid", "fulfilled", "completed"].includes(order.status) && (
                    <div className="border-t border-edge pt-3">
                      <p className="text-xs font-bold text-muted">{t.ordersHub.disputeTitle}</p>
                      <OrderDisputeForm
                        orderId={order.id}
                        openDispute={disputesByOrder.get(order.id) === "open"}
                      />
                      {disputesByOrder.get(order.id) &&
                        disputesByOrder.get(order.id) !== "open" && (
                          <p className="mt-1.5 text-xs text-muted">
                            {ar
                              ? DISPUTE_STATUS_COPY[
                                  disputesByOrder.get(order.id) as DisputeStatus
                                ].ar
                              : DISPUTE_STATUS_COPY[
                                  disputesByOrder.get(order.id) as DisputeStatus
                                ].en}
                          </p>
                        )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3 text-xs">
                    <span className="text-muted">
                      {ar
                        ? "سجلات الطلبات التجريبية لا تمثل مدفوعات حقيقية."
                        : "Unpaid demo order records do not represent real payments or live code delivery."}
                    </span>
                    <Link
                      href={`/checkout/success?order=${encodeURIComponent(order.orderNumber)}`}
                      className="font-bold text-primary hover:underline"
                    >
                      {t.mp.orders.viewOrderDetails} →
                    </Link>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyStateBox
          icon="🧾"
          title={t.ordersHub.emptyTitle}
          description={t.ordersHub.emptyText}
          actionHref="/products"
          actionLabel={t.cart.browse}
        />
      )}
    </div>
  );
}
