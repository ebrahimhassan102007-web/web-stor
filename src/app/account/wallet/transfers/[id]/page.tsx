import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getI18n } from "@/lib/i18n/server";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { AccountNav } from "@/components/account-nav";
import { BreadcrumbNav } from "@/components/ui/marketplace";
import {
  getTransferForUser,
  listTransferEvents,
} from "@/lib/wallet-transfer/service";
import {
  transferStatusChip,
  transferStatusLabel,
  transferWalletLabel,
} from "@/lib/wallet-transfer/status-labels";
import { WalletTransferActions } from "@/components/wallet-transfer-actions";
import { formatCents } from "@/lib/money";
import { parseTransferReference } from "@/lib/validation";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getI18n();
  return {
    title: locale === "ar" ? "طلب تحويل" : "Transfer request",
    robots: { index: false, follow: false },
  };
}

/**
 * One transfer request, read-only for its owner.
 *
 * The lookup is scoped to the signed-in user, so another account's order
 * number answers 404 here exactly as it does on the API (IDOR).
 */
export default async function WalletTransferDetailPage({ params }: PageProps) {
  const [{ locale, t }, user, { id }] = await Promise.all([
    getI18n(),
    getCurrentAccountUser(),
    params,
  ]);
  if (!user) redirect(`/login?next=${encodeURIComponent(`/account/wallet/transfers/${id}`)}`);

  const reference = parseTransferReference(id);
  if (!reference) notFound();
  const order = await getTransferForUser(user.id, reference.value);
  if (!order) notFound();

  const events = await listTransferEvents(order.id);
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
            { label: t.transfer.title, href: "/account/wallet/transfers" },
            { label: order.orderNumber },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl" dir="ltr">
            {order.orderNumber}
          </h1>
          <span data-testid="detail-status" className={transferStatusChip(order.status)}>
            {transferStatusLabel(t, order.status)}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted sm:text-sm">{t.transfer.detailTitle}</p>
      </div>

      <AccountNav locale={locale} active="/account/wallet" />

      <section className="mp-card divide-y divide-edge" aria-label={t.transfer.detailTitle}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="text-muted">{t.transfer.fromLabel}</span>
          <span className="font-bold">{transferWalletLabel(t, order.source)}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="text-muted">{t.transfer.toLabel}</span>
          <span className="font-bold">{transferWalletLabel(t, order.destination)}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="text-muted">{t.transfer.amountLabel}</span>
          <span className="font-extrabold tabular-nums">
            {formatCents(order.amountMinor, locale)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="text-muted">{t.transfer.feeLabel}</span>
          <span className="font-extrabold tabular-nums">
            {formatCents(order.feeMinor, locale)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="font-bold">{t.transfer.totalLabel}</span>
          <span className="font-black tabular-nums">
            {formatCents(order.totalMinor, locale)}
          </span>
        </div>
        {order.paymentReference ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
            <span className="text-muted">{t.transfer.referenceTitle}</span>
            <span className="font-bold" dir="ltr">
              {order.paymentReference}
            </span>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm">
          <span className="text-muted">{ar ? "أنشئ في" : "Created"}</span>
          <span>{dateFormat.format(order.createdAt)}</span>
        </div>
      </section>

      <WalletTransferActions
        orderNumber={order.orderNumber}
        status={order.status}
        hasReference={Boolean(order.paymentReference)}
      />

      <section aria-labelledby="transfer-timeline" className="space-y-3">
        <h2 id="transfer-timeline" className="text-base font-extrabold sm:text-lg">
          {t.transfer.timelineTitle}
        </h2>
        <ol data-testid="transfer-timeline" className="mp-card divide-y divide-edge">
          {events.map((event) => (
            <li
              key={event.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:text-sm"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-edge bg-raised text-sm font-bold"
                >
                  {event.toStatus === "completed"
                    ? "✓"
                    : event.toStatus === "rejected"
                      ? "✕"
                      : event.toStatus === "cancelled"
                        ? "−"
                        : "•"}
                </span>
                <div className="min-w-0">
                  <p className="font-bold">
                    {event.toStatus
                      ? transferStatusLabel(t, event.toStatus)
                      : event.action}
                  </p>
                  {event.detail ? (
                    <p className="text-[0.7rem] text-muted">{event.detail}</p>
                  ) : null}
                </div>
              </div>
              <span className="text-[0.7rem] text-muted">
                {dateFormat.format(event.createdAt)}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <Link
        href="/account/wallet/transfers"
        className="inline-flex text-xs font-bold text-primary hover:underline sm:text-sm"
      >
        ← {t.transfer.title}
      </Link>
    </div>
  );
}
