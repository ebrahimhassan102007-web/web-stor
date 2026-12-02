import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getI18n } from "@/lib/i18n/server";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { AccountNav } from "@/components/account-nav";
import { AlertBanner, BreadcrumbNav } from "@/components/ui/marketplace";
import { getWallet } from "@/lib/wallet-query";
import { formatCents } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return {
    title: locale === "ar" ? "المحفظة والإيداع" : "Wallet & deposits",
    robots: { index: false, follow: false },
  };
}

export default async function WalletPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const [{ locale, t }, user, params] = await Promise.all([
    getI18n(),
    getCurrentAccountUser(),
    searchParams,
  ]);
  if (!user) redirect("/login?next=%2Faccount%2Fwallet");

  const page = /^\d{1,4}$/.test(params.page ?? "") ? Number(params.page) : 1;
  const wallet = await getWallet(user.id, page);
  const ar = locale === "ar";
  const methods = ar
    ? ["فودافون كاش", "InstaPay", "البطاقات البنكية"]
    : ["Vodafone Cash", "InstaPay", "Bank cards"];

  const entryLabel = (entry: { entryType: string; direction: string }) => {
    switch (entry.entryType) {
      case "credit_topup":
        return t.walletHub.creditTopup;
      case "debit_order":
        return t.walletHub.debitOrder;
      case "credit_refund":
        return t.walletHub.creditRefund;
      default:
        return entry.direction === "credit"
          ? t.walletHub.creditOther
          : t.walletHub.debitOther;
    }
  };

  const entryTone = (entryType: string) =>
    entryType === "credit_refund"
      ? { chip: "badge-champagne", amount: "text-champagne" }
      : entryType === "credit_topup"
        ? { chip: "badge-green", amount: "text-success" }
        : { chip: "badge-neutral", amount: "text-foreground" };

  return (
    <div className="shell py-5 sm:py-7 space-y-6">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.account, href: "/account" },
            { label: ar ? "المحفظة والإيداع" : "Wallet & deposits" },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          {ar ? "المحفظة والإيداع" : "Wallet & deposits"}
        </h1>
        <p className="mt-1 text-xs text-muted sm:text-sm">
          {ar
            ? "تابع رصيدك وسجل العمليات المالي الثابت وحالة بوابات الإيداع."
            : "Review your wallet balances, funding gateway status, and immutable transaction ledger."}
        </p>
      </div>

      <AccountNav locale={locale} active="/account/wallet" />

      {/* Explicit Preview / Demo Disclosure Banner (Requirement 14) */}
      <AlertBanner tone="warning" title={t.mp.wallet.previewBannerTitle}>
        {t.mp.wallet.previewBannerText}
      </AlertBanner>

      {/* Balance KPI Grid: Total / Available / Pending */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="kpi-tile">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted">{t.mp.wallet.totalBalance}</span>
            <span className="badge-champagne">{wallet.currency}</span>
          </div>
          <strong className="mt-2 block text-2xl font-black sm:text-3xl">
            {formatCents(wallet.balanceCents, locale)}
          </strong>
          <p className="mt-1 text-xs text-muted">{t.walletHub.heroNote}</p>
        </div>

        <div className="kpi-tile">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted">{t.mp.wallet.availableBalance}</span>
            <span className="badge-green">{ar ? "متاح للشراء" : "Spendable"}</span>
          </div>
          <strong className="mt-2 block text-2xl font-black text-success sm:text-3xl">
            {formatCents(wallet.balanceCents, locale)}
          </strong>
          <p className="mt-1 text-xs text-muted">
            {ar ? "للشراء داخل متجر E-Vora فقط" : "For in-store checkout only"}
          </p>
        </div>

        <div className="kpi-tile">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted">{t.mp.wallet.pendingBalance}</span>
            <span className="badge-neutral">{ar ? "معلّق" : "Hold"}</span>
          </div>
          <strong className="mt-2 block text-2xl font-black sm:text-3xl">
            {formatCents(0, locale)}
          </strong>
          <p className="mt-1 text-xs text-muted">
            {ar ? "لا توجد إيداعات قيد المراجعة" : "No pending deposits"}
          </p>
        </div>
      </section>

      {/* Deposit & Withdrawal Status Cards */}
      <section id="payment-methods" className="grid gap-4 lg:grid-cols-12 scroll-mt-28">
        <div className="mp-card p-5 lg:col-span-8 space-y-3">
          <div>
            <h2 className="text-base font-extrabold">
              {ar ? "طرق الإيداع" : "Deposit methods"}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {ar
                ? "بوابات مقترحة للواجهة — غير مفعّلة في هذه المعاينة."
                : "Planned payment channels — disabled in this preview environment."}
            </p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {methods.map((method, i) => (
              <div
                key={method}
                className="flex items-center gap-3 rounded-lg border border-edge bg-raised/50 p-3.5"
              >
                <span
                  aria-hidden="true"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-edge bg-card text-lg"
                >
                  {["📱", "⚡", "💳"][i]}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold sm:text-sm">{method}</p>
                  <p className="text-[0.68rem] text-muted">
                    {ar ? "قريباً · غير متاح" : "Coming soon · disabled"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mp-card p-5 lg:col-span-4 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-extrabold">{t.mp.wallet.withdrawTitle}</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {t.mp.wallet.withdrawDesc}
            </p>
          </div>
          <Link href="/seller" className="btn-secondary mt-4 w-full py-2 text-xs">
            🏪 {t.hub.seller} →
          </Link>
        </div>
      </section>

      {/* Wallet transfers — one active request at a time (server-enforced). */}
      <section id="transfers" className="mp-card scroll-mt-28 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold">{t.transfer.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
              {t.transfer.subtitle}
            </p>
          </div>
          <Link
            href="/account/wallet/transfers"
            className="btn-primary shrink-0 px-4 py-2.5 text-xs sm:text-sm"
          >
            {t.transfer.openTransfer} →
          </Link>
        </div>
      </section>

      {/* Immutable Transaction History Ledger */}
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold sm:text-lg">{t.walletHub.ledgerTitle}</h2>
            <p className="text-xs text-muted">{t.walletHub.ledgerNote}</p>
          </div>
          <span className="badge-neutral tabular-nums">
            {wallet.history.length} {ar ? "قيد" : "entries"}
          </span>
        </div>

        <div className="mp-card divide-y divide-edge">
          {wallet.history.length ? (
            wallet.history.map((entry) => {
              const tone = entryTone(entry.entryType);
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs transition-colors hover:bg-hover/40 sm:text-sm"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-edge text-sm font-bold ${
                        entry.direction === "credit" ? "bg-success/10 text-success" : "bg-raised"
                      }`}
                    >
                      {entry.entryType === "credit_refund"
                        ? "↩"
                        : entry.direction === "credit"
                          ? "↓"
                          : "↑"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold">
                        {entryLabel(entry)}
                        {entry.description ? (
                          <span className="ms-2 font-normal text-muted">{entry.description}</span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[0.7rem] text-muted">
                        {new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(entry.createdAt)}
                        {entry.orderId ? <span dir="ltr"> · {entry.orderId}</span> : null}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className={`hidden sm:inline-flex ${tone.chip}`}>
                      {entry.entryType === "debit_order"
                        ? ar
                          ? "خصم"
                          : "debit"
                        : ar
                          ? "دائن"
                          : "credit"}
                    </span>
                    <span className={`font-extrabold tabular-nums ${tone.amount}`}>
                      {entry.direction === "credit" ? "+" : "−"}
                      {formatCents(entry.amountCents, locale)}
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="p-6 text-center text-xs text-muted sm:text-sm">{t.walletHub.empty}</p>
          )}
        </div>

        <div className="mt-3 flex justify-between text-xs font-bold">
          {page > 1 ? (
            <Link className="text-primary hover:underline" href={`/account/wallet?page=${page - 1}`}>
              ← {ar ? "الأحدث" : "Newer"}
            </Link>
          ) : (
            <span />
          )}
          {wallet.history.length === wallet.pageSize ? (
            <Link className="text-primary hover:underline" href={`/account/wallet?page=${page + 1}`}>
              {ar ? "الأقدم" : "Older"} →
            </Link>
          ) : null}
        </div>
      </section>

      {/* Honest Deposit Guard Card (required by S-27) */}
      <div className="mp-card border-primary/25 bg-primary/[0.05] p-5">
        <h2 className="text-sm font-extrabold sm:text-base">
          {ar ? "الإيداع غير مفعّل في المعاينة" : "Deposits are not enabled in this preview"}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-muted sm:text-sm">
          {ar
            ? "لا تقم بتحويل أي مبالغ مالية أو إدخال بيانات بطاقة بنكية هنا. يتطلب تفعيل الإيداع بوابة دفع موثّقة ومعتمدة."
            : "Do not transfer money or enter bank card details here. Live deposits require an active verified payment gateway."}
        </p>
        <Link href="/contact" className="mt-3 inline-flex text-xs font-bold text-primary hover:underline">
          {ar ? "تواصل مع الدعم" : "Contact support"} →
        </Link>
      </div>
    </div>
  );
}
