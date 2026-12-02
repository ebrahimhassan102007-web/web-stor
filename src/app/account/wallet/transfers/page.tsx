import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getI18n } from "@/lib/i18n/server";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { AccountNav } from "@/components/account-nav";
import { AlertBanner, BreadcrumbNav } from "@/components/ui/marketplace";
import {
  getActiveTransferForUser,
  listTransfersForUser,
} from "@/lib/wallet-transfer/service";
import {
  transferStatusChip,
  transferStatusLabel,
  transferWalletLabel,
} from "@/lib/wallet-transfer/status-labels";
import { WalletTransferForm } from "@/components/wallet-transfer-form";
import { formatCents } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return {
    title: locale === "ar" ? "تحويلات المحفظة" : "Wallet transfers",
    robots: { index: false, follow: false },
  };
}

/**
 * Transfer requests hub: create one request (when none is active), see the
 * active one, and browse your own history. The one-active rule shown here
 * is presentation only — the database's partial unique index is what
 * actually enforces it against concurrent POSTs.
 */
export default async function WalletTransfersPage() {
  const [{ locale, t }, user] = await Promise.all([
    getI18n(),
    getCurrentAccountUser(),
  ]);
  if (!user) redirect("/login?next=%2Faccount%2Fwallet%2Ftransfers");

  const [active, transfers] = await Promise.all([
    getActiveTransferForUser(user.id),
    listTransfersForUser(user.id),
  ]);
  const ar = locale === "ar";
  const dateFormat = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div className="shell py-5 sm:py-7 space-y-6">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.account, href: "/account" },
            { label: ar ? "المحفظة" : "Wallet", href: "/account/wallet" },
            { label: t.transfer.title },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          {t.transfer.title}
        </h1>
        <p className="mt-1 text-xs text-muted sm:text-sm">{t.transfer.subtitle}</p>
      </div>

      <AccountNav locale={locale} active="/account/wallet" />

      {active ? (
        <div
          data-testid="transfer-active-banner"
          className="mp-card border-champagne/40 bg-champagne/[0.06] p-5 space-y-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-extrabold sm:text-base">
              {t.transfer.activeTitle}
            </h2>
            <span className={transferStatusChip(active.status)}>
              {transferStatusLabel(t, active.status)}
            </span>
          </div>
          <p className="text-xs text-muted sm:text-sm">{t.transfer.activeMessage}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={`/account/wallet/transfers/${active.orderNumber}`}
              className="btn-primary px-4 py-2 text-xs"
            >
              {t.transfer.activeOpen} · <span dir="ltr">{active.orderNumber}</span>
            </Link>
          </div>
        </div>
      ) : (
        <WalletTransferForm />
      )}

      <section aria-labelledby="transfer-history" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="transfer-history" className="text-base font-extrabold sm:text-lg">
            {t.transfer.yourRequests}
          </h2>
          <Link href="/account/wallet" className="text-xs font-bold text-primary hover:underline">
            ← {t.transfer.backToWallet}
          </Link>
        </div>

        {transfers.length === 0 ? (
          <div className="mp-card p-6 text-center">
            <p className="text-sm font-bold">{t.transfer.noTransfersTitle}</p>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              {t.transfer.noTransfersText}
            </p>
          </div>
        ) : (
          <div className="mp-card divide-y divide-edge">
            {transfers.map((order) => (
              <Link
                key={order.id}
                href={`/account/wallet/transfers/${order.orderNumber}`}
                data-testid="transfer-row"
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs transition-colors hover:bg-hover/40 sm:text-sm"
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-extrabold" dir="ltr">
                    {order.orderNumber}
                  </p>
                  <p className="text-muted">
                    {transferWalletLabel(t, order.source)} →{" "}
                    {transferWalletLabel(t, order.destination)}
                  </p>
                  <p className="text-[0.7rem] text-muted">
                    {dateFormat.format(order.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-extrabold tabular-nums">
                    {formatCents(order.totalMinor, locale)}
                  </span>
                  <span className={transferStatusChip(order.status)}>
                    {transferStatusLabel(t, order.status)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <AlertBanner tone="info" title={t.transfer.feeLabel}>
        {t.transfer.feeNote}
      </AlertBanner>
    </div>
  );
}
