"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { csrfFetch } from "@/lib/security/csrf-client";
import { useI18n } from "@/components/locale-provider";
import { formatCount } from "@/lib/seller-format";
import { formatCents } from "@/lib/money";

export type SellerProductView = {
  id: number;
  slug?: string;
  name: string;
  categoryName?: string;
  priceCents: number;
  stock: number;
  isActive: boolean;
};

export type SellerCategoryView = { id: number; name: string };

export type SellerPerformanceView = {
  settledOrders: number;
  grossCents: number;
  commissionCents: number;
  escrowCents: number;
  eligibleCents: number;
  vaultStock: number;
  totalProducts?: number;
  activeListings?: number;
  totalListedStock?: number;
};

export type SellerOrderLineView = {
  key: string;
  orderNumber: string;
  status: string;
  createdAtIso: string;
  productName: string;
  quantity: number;
  lineTotalCents: number;
};

export type SellerStoreInfoView = {
  storeName: string;
  storeSlug: string;
  storeDescription: string;
  country: string;
  statusLabel: string;
  payoutBlocked: boolean;
};

export type SellerGateItemView = {
  key: string;
  label: string;
  ok: boolean;
  hint: string;
  href: string;
};

type SectionKey =
  | "overview"
  | "products"
  | "add-product"
  | "inventory"
  | "orders"
  | "sales"
  | "earnings"
  | "vault"
  | "security"
  | "settings";

type ApiBody = { ok?: boolean; error?: string; data?: Record<string, unknown> };

export function SellerWorkspace({
  products,
  categories,
  performance,
  recentOrders = [],
  storeInfo,
  gateChecks = [],
  canPublish,
}: {
  products: SellerProductView[];
  categories: SellerCategoryView[];
  performance: SellerPerformanceView;
  recentOrders?: SellerOrderLineView[];
  storeInfo?: SellerStoreInfoView;
  gateChecks?: SellerGateItemView[];
  canPublish: boolean;
}) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const router = useRouter();

  const [section, setSection] = useState<SectionKey>("overview");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [categoryId, setCategoryId] = useState(String(categories[0]?.id ?? ""));
  const [inputType, setInputType] = useState("none");

  const [stockTarget, setStockTarget] = useState(String(products[0]?.id ?? ""));
  const [codes, setCodes] = useState("");

  function fail(code: string | undefined) {
    setError(
      code === "SELLER_GATES_INCOMPLETE"
        ? t.seller.errors.gates
        : code === "RATE_LIMITED"
          ? t.seller.errors.rateLimited
          : t.seller.errors.generic,
    );
  }

  async function createProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canPublish) return;
    setBusy("create");
    setError("");
    setNotice("");
    const cents = Math.round(Number(price) * 100);
    try {
      const response = await csrfFetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          nameAr,
          description,
          priceCents: cents,
          categoryId: Number(categoryId),
          inputType,
        }),
      });
      const body = (await response.json().catch(() => null)) as ApiBody | null;
      if (!response.ok || !body?.ok) {
        fail(body?.error);
        setBusy("");
        return;
      }
      setNotice(t.seller.errors.productCreated);
      setName("");
      setNameAr("");
      setDescription("");
      setPrice("");
      router.refresh();
      setSection("products");
    } catch {
      fail(undefined);
    }
    setBusy("");
  }

  async function importStock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canPublish) return;
    setBusy("stock");
    setError("");
    setNotice("");
    try {
      const response = await csrfFetch(
        `/api/seller/products/${encodeURIComponent(stockTarget)}/stock`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ raw: codes }),
        },
      );
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { imported?: number; duplicates?: number };
      } | null;
      if (!response.ok || !body?.ok) {
        fail(body?.error);
        setBusy("");
        return;
      }
      setNotice(
        t.seller.errors.imported
          .replace("{imported}", formatCount(body.data?.imported ?? 0, locale))
          .replace("{duplicates}", formatCount(body.data?.duplicates ?? 0, locale)),
      );
      setCodes("");
      router.refresh();
    } catch {
      fail(undefined);
    }
    setBusy("");
  }

  async function togglePublish(product: SellerProductView) {
    if (busy || !canPublish) return;
    setBusy(`toggle-${product.id}`);
    setError("");
    setNotice("");
    try {
      const response = await csrfFetch(`/api/seller/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !product.isActive }),
      });
      const body = (await response.json().catch(() => null)) as ApiBody | null;
      if (!response.ok || !body?.ok) fail(body?.error);
      else router.refresh();
    } catch {
      fail(undefined);
    }
    setBusy("");
  }

  function jumpToRestock(productId: number) {
    setStockTarget(String(productId));
    setSection("vault");
  }

  const navItems: { key: SectionKey; icon: string; label: string; badge?: number }[] = [
    { key: "overview", icon: "📊", label: t.mp.seller.navOverview },
    { key: "products", icon: "📦", label: t.mp.seller.navProducts, badge: products.length },
    { key: "add-product", icon: "➕", label: t.mp.seller.navAddProduct },
    {
      key: "inventory",
      icon: "📋",
      label: t.mp.seller.navInventory,
      badge: products.filter((p) => p.stock <= 5).length || undefined,
    },
    { key: "orders", icon: "🧾", label: t.mp.seller.navOrders, badge: recentOrders.length },
    { key: "sales", icon: "📈", label: t.mp.seller.navSales },
    { key: "earnings", icon: "💰", label: t.mp.seller.navEarnings },
    { key: "vault", icon: "🔐", label: t.mp.seller.navVault, badge: performance.vaultStock },
    { key: "security", icon: "🛡️", label: t.mp.seller.navSecurity },
    { key: "settings", icon: "⚙️", label: t.mp.seller.navSettings },
  ];

  const lowOrOutProducts = products.filter((p) => p.stock <= 5);
  const grossBase = Math.max(performance.grossCents, 1);

  const overviewKpis = [
    { label: t.mp.seller.kpiTotalSales, value: formatCents(performance.grossCents, locale) },
    { label: t.mp.seller.kpiOrders, value: String(performance.settledOrders) },
    {
      label: t.mp.seller.kpiProducts,
      value: String(performance.totalProducts ?? products.length),
    },
    {
      label: t.mp.seller.kpiActiveListings,
      value: String(
        performance.activeListings ?? products.filter((p) => p.isActive).length,
      ),
    },
    { label: t.mp.seller.kpiInventory, value: String(performance.vaultStock) },
    { label: t.mp.seller.kpiEarnings, value: formatCents(performance.eligibleCents, locale) },
    {
      label: t.mp.seller.kpiPendingPayout,
      value: formatCents(performance.escrowCents, locale),
    },
  ];

  const renderProductTableAndCards = () => {
    if (products.length === 0) {
      return (
        <div className="py-8 text-center text-xs text-muted">
          <p>{t.seller.noProducts}</p>
          {canPublish && (
            <button
              type="button"
              onClick={() => setSection("add-product")}
              className="btn-primary mt-3 px-4 py-2 text-xs"
            >
              ➕ {t.mp.seller.navAddProduct}
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <p className="text-[0.72rem] text-muted">ⓘ {t.mp.seller.actionEditHint}</p>

        {/* Desktop Data Table (md+) */}
        <div className="hidden overflow-x-auto rounded-lg border border-edge md:block">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-raised text-muted">
              <tr>
                <th className="px-3.5 py-2.5 text-start font-extrabold">
                  {t.mp.seller.tableProduct}
                </th>
                <th className="px-3.5 py-2.5 text-start font-extrabold">
                  {t.mp.seller.tableCategory}
                </th>
                <th className="px-3.5 py-2.5 text-start font-extrabold">
                  {t.mp.seller.tablePrice}
                </th>
                <th className="px-3.5 py-2.5 text-start font-extrabold">
                  {t.mp.seller.tableStock}
                </th>
                <th className="px-3.5 py-2.5 text-start font-extrabold">
                  {t.mp.seller.tableStatus}
                </th>
                <th className="px-3.5 py-2.5 text-end font-extrabold">
                  {t.mp.seller.tableActions}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge bg-card">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-hover/40">
                  <td className="px-3.5 py-3 font-bold text-foreground">{p.name}</td>
                  <td className="px-3.5 py-3 text-muted">{p.categoryName ?? "—"}</td>
                  <td className="px-3.5 py-3 font-extrabold tabular-nums">
                    {formatCents(p.priceCents, locale)}
                  </td>
                  <td className="px-3.5 py-3 tabular-nums">
                    <span
                      className={
                        p.stock === 0
                          ? "badge-red"
                          : p.stock <= 5
                            ? "badge-champagne"
                            : "badge-green"
                      }
                    >
                      {p.stock}
                    </span>
                  </td>
                  <td className="px-3.5 py-3">
                    <span className={p.isActive ? "badge-green" : "badge-neutral"}>
                      {p.isActive ? t.mp.seller.statusPublished : t.mp.seller.statusDraft}
                    </span>
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {canPublish && (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => void togglePublish(p)}
                            className="btn-secondary px-2.5 py-1 text-[0.7rem]"
                          >
                            {p.isActive
                              ? t.mp.seller.actionDeactivate
                              : t.mp.seller.actionActivate}
                          </button>
                          <button
                            type="button"
                            onClick={() => jumpToRestock(p.id)}
                            className="btn-secondary px-2.5 py-1 text-[0.7rem]"
                          >
                            🔐 {t.mp.seller.actionInventory}
                          </button>
                        </>
                      )}
                      {p.slug && (
                        <Link
                          href={`/products/${p.slug}`}
                          className="btn-ghost px-2.5 py-1 text-[0.7rem]"
                        >
                          {t.mp.seller.actionView}
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Responsive Product Cards (< md) — Zero Horizontal Overflow */}
        <div className="grid gap-2.5 md:hidden">
          {products.map((p) => (
            <article key={p.id} className="rounded-lg border border-edge bg-raised/40 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[0.68rem] font-semibold text-muted">
                    {p.categoryName ?? "—"}
                  </p>
                  <h4 className="truncate text-sm font-extrabold">{p.name}</h4>
                </div>
                <span className={p.isActive ? "badge-green" : "badge-neutral"}>
                  {p.isActive ? t.mp.seller.statusPublished : t.mp.seller.statusDraft}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-edge/60 pt-2 text-xs">
                <span className="font-black tabular-nums">
                  {formatCents(p.priceCents, locale)}
                </span>
                <span className="text-muted">
                  {t.mp.seller.tableStock}:{" "}
                  <strong className="text-foreground tabular-nums">{p.stock}</strong>
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {canPublish && (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void togglePublish(p)}
                      className="btn-secondary flex-1 py-1.5 text-xs"
                    >
                      {p.isActive
                        ? t.mp.seller.actionDeactivate
                        : t.mp.seller.actionActivate}
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToRestock(p.id)}
                      className="btn-secondary flex-1 py-1.5 text-xs"
                    >
                      🔐 {t.mp.seller.actionInventory}
                    </button>
                  </>
                )}
                {p.slug && (
                  <Link href={`/products/${p.slug}`} className="btn-ghost py-1.5 px-3 text-xs">
                    {t.mp.seller.actionView}
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  };

  const renderSalesBreakdown = () => (
    <div className="mp-card p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold sm:text-base">
          {t.mp.seller.salesChartTitle}
        </h3>
        <span className="badge-neutral tabular-nums">
          {performance.settledOrders} {ar ? "طلب" : "orders"}
        </span>
      </div>

      {performance.grossCents === 0 ? (
        <p className="rounded-lg border border-edge bg-raised/40 p-4 text-xs text-muted">
          {t.mp.seller.salesChartEmpty}
        </p>
      ) : (
        <div className="space-y-3 text-xs">
          {[
            {
              label: t.seller.gross,
              cents: performance.grossCents,
              barClass: "bg-foreground",
            },
            {
              label: t.seller.eligible,
              cents: performance.eligibleCents,
              barClass: "bg-success",
            },
            {
              label: t.seller.escrow,
              cents: performance.escrowCents,
              barClass: "bg-amber-500",
            },
            {
              label: t.seller.commission,
              cents: performance.commissionCents,
              barClass: "bg-primary",
            },
          ].map((row) => {
            const pct = Math.min(100, Math.round((row.cents / grossBase) * 100));
            return (
              <div key={row.label} className="space-y-1">
                <div className="flex justify-between font-semibold">
                  <span>{row.label}</span>
                  <span className="tabular-nums">{formatCents(row.cents, locale)}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-raised">
                  <div
                    className={`h-full rounded-full ${row.barClass}`}
                    style={{ width: `${Math.max(pct, row.cents > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderRecentOrders = () => (
    <div className="mp-card p-4 sm:p-5 space-y-3">
      <h3 className="text-sm font-extrabold sm:text-base">
        {t.mp.seller.recentOrdersTitle}
      </h3>
      {recentOrders.length === 0 ? (
        <p className="rounded-lg border border-edge bg-raised/40 p-4 text-xs text-muted">
          {t.mp.seller.recentOrdersEmpty}
        </p>
      ) : (
        <ul className="divide-y divide-edge text-xs">
          {recentOrders.map((line) => (
            <li key={line.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="font-bold text-foreground">
                  {line.productName} <span className="text-muted">× {line.quantity}</span>
                </p>
                <p className="font-mono text-[0.68rem] text-muted">
                  #{line.orderNumber} ·{" "}
                  {new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
                    dateStyle: "medium",
                  }).format(new Date(line.createdAtIso))}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="badge-neutral">{line.status}</span>
                <span className="font-extrabold tabular-nums">
                  {formatCents(line.lineTotalCents, locale)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const renderInventoryAlerts = () => (
    <div className="mp-card p-4 sm:p-5 space-y-3">
      <h3 className="text-sm font-extrabold sm:text-base">
        {t.mp.seller.inventoryWarningsTitle}
      </h3>
      {lowOrOutProducts.length === 0 ? (
        <p className="rounded-lg border border-success/30 bg-success/[0.06] p-3.5 text-xs font-semibold text-success">
          ✓ {t.mp.seller.inventoryAllHealthy}
        </p>
      ) : (
        <ul className="divide-y divide-edge text-xs">
          {lowOrOutProducts.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-bold">{item.name}</p>
                <span className={item.stock === 0 ? "badge-red mt-1" : "badge-champagne mt-1"}>
                  {item.stock === 0
                    ? t.mp.seller.outOfStockBadge
                    : `${t.mp.seller.lowStockBadge}: ${item.stock}`}
                </span>
              </div>
              {canPublish && (
                <button
                  type="button"
                  onClick={() => jumpToRestock(item.id)}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  🔐 {t.mp.seller.restockAction}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
      {/* ================================================================ */}
      {/* SELLER CENTRAL NAVIGATION SIDEBAR (Desktop) + RAIL (Mobile)      */}
      {/* ================================================================ */}
      <aside className="lg:sticky lg:top-28 lg:col-span-3">
        {/* Mobile Scrollable Tab Rail */}
        <nav
          aria-label={t.mp.seller.centralTitle}
          className="rail-scroll mp-card p-1.5 lg:hidden"
        >
          {navItems.map((item) => {
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                  active ? "bg-primary text-white" : "text-muted hover:text-foreground"
                }`}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Desktop Vertical Seller Central Menu */}
        <nav
          aria-label={t.mp.seller.centralTitle}
          className="mp-card hidden p-2.5 lg:block space-y-0.5"
        >
          {navItems.map((item) => {
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-primary text-white"
                    : "text-foreground/85 hover:bg-hover"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === "number" && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[0.65rem] tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-raised text-muted"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* ================================================================ */}
      {/* SELLER CENTRAL MAIN WORKSPACE PANEL                              */}
      {/* ================================================================ */}
      <div className="min-w-0 lg:col-span-9 space-y-5">
        {notice && (
          <div className="rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-xs font-bold text-success">
            ✓ {notice}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-2.5 text-xs font-bold text-primary"
          >
            {error}
          </div>
        )}

        {/* 1. OVERVIEW */}
        {section === "overview" && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {overviewKpis.map((k) => (
                <div key={k.label} className="kpi-tile">
                  <span className="block text-[0.68rem] font-bold uppercase text-muted">
                    {k.label}
                  </span>
                  <strong className="mt-1 block text-lg font-black sm:text-xl">
                    {k.value}
                  </strong>
                </div>
              ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              {renderSalesBreakdown()}
              {renderInventoryAlerts()}
            </div>

            {renderRecentOrders()}

            <div className="mp-card p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold sm:text-base">
                  {t.seller.productsTitle}
                </h3>
                {canPublish && (
                  <button
                    type="button"
                    onClick={() => setSection("add-product")}
                    className="btn-primary px-3 py-1.5 text-xs"
                  >
                    ➕ {t.mp.seller.navAddProduct}
                  </button>
                )}
              </div>
              {renderProductTableAndCards()}
            </div>
          </div>
        )}

        {/* 2. PRODUCTS */}
        {section === "products" && (
          <div className="mp-card p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
              <h2 className="text-base font-extrabold sm:text-lg">
                {t.seller.productsTitle}
              </h2>
              {canPublish && (
                <button
                  type="button"
                  onClick={() => setSection("add-product")}
                  className="btn-primary px-3.5 py-1.5 text-xs"
                >
                  ➕ {t.mp.seller.navAddProduct}
                </button>
              )}
            </div>
            {renderProductTableAndCards()}
          </div>
        )}

        {/* 3. ADD PRODUCT */}
        {section === "add-product" && (
          <div className="mp-card p-4 sm:p-6 space-y-4">
            <h2 className="border-b border-edge pb-3 text-base font-extrabold sm:text-lg">
              {t.seller.newProductTitle}
            </h2>
            {!canPublish ? (
              <p className="text-xs text-primary font-semibold">{t.seller.notReady}</p>
            ) : (
              <form onSubmit={createProduct} className="space-y-4 text-xs sm:text-sm">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      {t.seller.productName} *
                    </label>
                    <input
                      required
                      minLength={3}
                      maxLength={140}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="input-dark"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      {t.seller.productNameAr}
                    </label>
                    <input
                      maxLength={140}
                      value={nameAr}
                      onChange={(e) => setNameAr(e.target.value)}
                      className="input-dark"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold">
                    {t.seller.productDescription} *
                  </label>
                  <textarea
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="input-dark"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      {t.seller.price} *
                    </label>
                    <input
                      required
                      type="number"
                      min="0.50"
                      max="2000"
                      step="0.01"
                      dir="ltr"
                      placeholder={t.seller.priceHint}
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      className="input-dark"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      {t.seller.category}
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="input-dark"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">
                      {t.seller.fulfillmentType}
                    </label>
                    <select
                      value={inputType}
                      onChange={(e) => setInputType(e.target.value)}
                      className="input-dark"
                    >
                      <option value="none">{t.mp.card.reqInstant}</option>
                      <option value="player-id">{t.mp.card.reqPlayerId}</option>
                      <option value="region">{t.mp.card.reqRegion}</option>
                      <option value="activation-email">{t.mp.card.reqEmail}</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy === "create"}
                  className="btn-primary min-h-11 px-6 py-2.5 text-sm"
                >
                  {busy === "create" ? t.seller.creating : t.seller.createProduct}
                </button>
              </form>
            )}
          </div>
        )}

        {/* 4. INVENTORY */}
        {section === "inventory" && (
          <div className="space-y-4">
            {renderInventoryAlerts()}
            <div className="mp-card p-4 sm:p-6">
              <h3 className="mb-3 text-base font-extrabold">{t.mp.seller.navInventory}</h3>
              {renderProductTableAndCards()}
            </div>
          </div>
        )}

        {/* 5. ORDERS */}
        {section === "orders" && renderRecentOrders()}

        {/* 6. SALES */}
        {section === "sales" && (
          <div className="space-y-4">
            {renderSalesBreakdown()}
            {renderRecentOrders()}
          </div>
        )}

        {/* 7. EARNINGS */}
        {section === "earnings" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="kpi-tile">
                <span className="text-xs text-muted">{t.seller.gross}</span>
                <strong className="mt-1 block text-xl font-black">
                  {formatCents(performance.grossCents, locale)}
                </strong>
              </div>
              <div className="kpi-tile">
                <span className="text-xs text-muted">{t.seller.commission}</span>
                <strong className="mt-1 block text-xl font-black text-muted">
                  {formatCents(performance.commissionCents, locale)}
                </strong>
              </div>
              <div className="kpi-tile">
                <span className="text-xs text-muted">{t.seller.escrow}</span>
                <strong className="mt-1 block text-xl font-black text-champagne">
                  {formatCents(performance.escrowCents, locale)}
                </strong>
              </div>
              <div className="kpi-tile">
                <span className="text-xs text-muted">{t.seller.eligible}</span>
                <strong className="mt-1 block text-xl font-black text-success">
                  {formatCents(performance.eligibleCents, locale)}
                </strong>
              </div>
            </div>
            {renderSalesBreakdown()}
          </div>
        )}

        {/* 8. DIGITAL VAULT / CODE IMPORT */}
        {section === "vault" && (
          <div className="mp-card p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
              <div>
                <h2 className="text-base font-extrabold sm:text-lg">
                  🔐 {t.seller.stockTitle}
                </h2>
                <p className="mt-0.5 text-xs text-muted">{t.seller.stockHint}</p>
              </div>
              <span className="badge-green tabular-nums">
                {performance.vaultStock} {ar ? "كود مختوم" : "sealed"}
              </span>
            </div>

            {!canPublish ? (
              <p className="text-xs font-semibold text-primary">{t.seller.notReady}</p>
            ) : products.length === 0 ? (
              <p className="text-xs text-muted">{t.seller.noProducts}</p>
            ) : (
              <form onSubmit={importStock} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-bold">
                    {t.mp.seller.tableProduct}
                  </label>
                  <select
                    value={stockTarget}
                    onChange={(e) => setStockTarget(e.target.value)}
                    className="input-dark"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({t.mp.seller.tableStock}: {p.stock})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold">
                    {t.seller.stockTitle}
                  </label>
                  <textarea
                    required
                    rows={5}
                    dir="ltr"
                    value={codes}
                    onChange={(e) => setCodes(e.target.value)}
                    placeholder={"XXXX-YYYY-ZZZZ-0001\nXXXX-YYYY-ZZZZ-0002"}
                    className="input-dark font-mono text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy === "stock"}
                  className="btn-primary min-h-11 px-6 py-2.5 text-sm"
                >
                  {busy === "stock" ? t.seller.importing : t.seller.importCodes}
                </button>
              </form>
            )}
          </div>
        )}

        {/* 9. SECURITY GATES */}
        {section === "security" && (
          <div className="mp-card p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-extrabold sm:text-lg">
              🛡️ {t.mp.seller.navSecurity}
            </h2>
            <ul className="space-y-2.5 text-xs sm:text-sm">
              {gateChecks.map((g) => (
                <li
                  key={g.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-raised/40 p-3.5"
                >
                  <span className="font-bold">{g.label}</span>
                  {g.ok ? (
                    <span className="badge-green">✓ OK</span>
                  ) : (
                    <Link href={g.href} className="font-bold text-primary hover:underline">
                      {g.hint} →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 10. STORE SETTINGS */}
        {section === "settings" && (
          <div className="mp-card p-4 sm:p-6 space-y-4">
            <h2 className="border-b border-edge pb-3 text-base font-extrabold sm:text-lg">
              ⚙️ {t.mp.seller.storeSettingsTitle}
            </h2>
            {storeInfo && (
              <dl className="divide-y divide-edge text-xs sm:text-sm">
                <div className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-muted">{t.seller.storeName}</dt>
                  <dd className="col-span-2 font-bold">{storeInfo.storeName}</dd>
                </div>
                <div className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-muted">{t.seller.storeSlug}</dt>
                  <dd className="col-span-2 font-mono" dir="ltr">
                    /{storeInfo.storeSlug}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-muted">{t.seller.statusLabel}</dt>
                  <dd className="col-span-2">{storeInfo.statusLabel}</dd>
                </div>
                <div className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-muted">{t.seller.country}</dt>
                  <dd className="col-span-2 font-mono">{storeInfo.country}</dd>
                </div>
                <div className="grid grid-cols-3 gap-2 py-2.5">
                  <dt className="font-semibold text-muted">
                    {t.mp.seller.commissionPolicyLabel}
                  </dt>
                  <dd className="col-span-2">{t.mp.seller.commissionPolicyVal}</dd>
                </div>
              </dl>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
