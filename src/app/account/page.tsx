import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { AccountProfileForm } from "@/components/account-profile-form";
import { AccountNav } from "@/components/account-nav";
import { SignOutButton } from "@/components/sign-out-button";
import { AccountSessions } from "@/components/account-sessions";
import { AccountPasswordForm } from "@/components/account-password-form";
import { TwoFactorCard } from "@/components/two-factor-card";
import { LanguageToggle, ThemeToggle } from "@/components/preference-toggles";
import { AlertBanner, BreadcrumbNav } from "@/components/ui/marketplace";
import { db, orders } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { getCurrentAccountUser } from "@/lib/security/account-session";
import { getWallet } from "@/lib/wallet-query";
import { formatCents } from "@/lib/money";
import { fill } from "@/lib/i18n/dictionary";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t.meta.accountTitle,
    description: t.meta.accountDescription,
    robots: { index: false, follow: false },
  };
}

async function getAccountRecentOrders(userId: string) {
  if (!process.env.DATABASE_URL?.trim()) return [];
  try {
    return await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        totalCents: orders.totalCents,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt))
      .limit(5);
  } catch {
    return [];
  }
}

export default async function AccountPage() {
  const [{ locale, t }, user] = await Promise.all([
    getI18n(),
    getCurrentAccountUser(),
  ]);
  if (!user) redirect("/login?next=%2Faccount");

  const [recentOrders, wallet] = await Promise.all([
    getAccountRecentOrders(user.id),
    getWallet(user.id, 1).catch(() => ({
      balanceCents: 0,
      currency: "USD" as const,
      history: [],
      page: 1,
      pageSize: 20,
    })),
  ]);

  const ar = locale === "ar";
  const firstName = user.displayName.split(" ")[0] || user.displayName;
  const createdDate = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
    year: "numeric",
    month: "long",
  }).format(user.createdAt);
  const dateFmt = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
    dateStyle: "medium",
  });

  const commandCards = [
    {
      href: "/account/orders",
      icon: "📦",
      title: t.mp.account.cardOrdersTitle,
      desc: t.mp.account.cardOrdersDesc,
    },
    {
      href: "/account/wallet",
      icon: "💳",
      title: t.mp.account.cardWalletTitle,
      desc: t.mp.account.cardWalletDesc,
    },
    {
      href: "#profile-settings",
      icon: "👤",
      title: t.mp.account.cardSettingsTitle,
      desc: t.mp.account.cardSettingsDesc,
    },
    {
      href: "#security",
      icon: "🛡️",
      title: t.mp.account.cardSecurityTitle,
      desc: t.mp.account.cardSecurityDesc,
    },
    {
      href: "#delivery-addresses",
      icon: "⚡",
      title: t.mp.account.cardAddressesTitle,
      desc: t.mp.account.cardAddressesDesc,
    },
    {
      href: "/account/wallet#payment-methods",
      icon: "🏦",
      title: t.mp.account.cardPaymentsTitle,
      desc: t.mp.account.cardPaymentsDesc,
    },
    {
      href: "/seller",
      icon: "🏪",
      title: t.mp.account.cardSellerTitle,
      desc: t.mp.account.cardSellerDesc,
    },
    {
      href: "/support-bot",
      icon: "💬",
      title: t.mp.account.cardSupportTitle,
      desc: t.mp.account.cardSupportDesc,
    },
    {
      href: "#devices",
      icon: "💻",
      title: t.mp.account.cardDevicesTitle,
      desc: t.mp.account.cardDevicesDesc,
    },
    {
      href: "#preferences",
      icon: "🌐",
      title: t.mp.account.cardPrefsTitle,
      desc: t.mp.account.cardPrefsDesc,
    },
  ] as const;

  return (
    <div className="shell py-5 sm:py-7 space-y-6">
      <div>
        <BreadcrumbNav
          items={[
            { label: t.nav.home, href: "/" },
            { label: t.nav.account },
          ]}
          ariaLabel={t.a11y.breadcrumb}
        />

        {/* Amazon "Your Account" Welcome Header */}
        <div className="mp-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                {fill(t.mp.account.helloName, { name: firstName })}
              </h1>
              <span className={user.emailVerifiedAt ? "badge-green" : "badge-red"}>
                {user.emailVerifiedAt
                  ? ar
                    ? "البريد موثّق"
                    : "Email verified"
                  : ar
                    ? "البريد غير موثّق"
                    : "Email unverified"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              {user.email} · {fill(t.auth.memberSince, { date: createdDate })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href="/account/orders" className="btn-primary min-h-10 px-4 py-2 text-xs sm:text-sm">
              {t.mp.account.cardOrdersTitle}
            </Link>
            <Link href="/seller" className="btn-secondary min-h-10 px-4 py-2 text-xs sm:text-sm">
              🏪 {t.hub.seller}
            </Link>
          </div>
        </div>
      </div>

      <AccountNav locale={locale} active="/account" />

      {/* ================================================================ */}
      {/* AMAZON "YOUR ACCOUNT" COMMAND CARDS GRID                         */}
      {/* ================================================================ */}
      <section
        aria-label={t.hub.title}
        className="stagger grid grid-cols-2 gap-2.5 lg:grid-cols-5"
      >
        {commandCards.map((card, index) => (
          <Link
            key={card.href}
            href={card.href}
            className="mp-card lift group flex flex-col justify-between p-3.5 sm:p-4"
            style={{ "--i": Math.min(index, 5) } as React.CSSProperties}
          >
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-edge bg-raised text-lg"
              >
                {card.icon}
              </span>
              <div className="min-w-0">
                <h2 className="text-xs font-extrabold leading-snug group-hover:text-primary sm:text-sm">
                  {card.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-[0.68rem] leading-relaxed text-muted sm:text-xs">
                  {card.desc}
                </p>
              </div>
            </div>
          </Link>
        ))}
      </section>

      {/* ================================================================ */}
      {/* OVERVIEW ROW: RECENT ORDERS + SECURITY + WALLET SUMMARY          */}
      {/* ================================================================ */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Recent Orders Panel (Real DB Data) */}
        <section className="mp-card p-4 sm:p-5 lg:col-span-6 flex flex-col justify-between">
          <div>
            <div className="mb-3 flex items-center justify-between border-b border-edge pb-2.5">
              <h2 className="text-sm font-extrabold sm:text-base">
                {t.mp.account.recentOrdersTitle}
              </h2>
              <Link href="/account/orders" className="text-xs font-bold text-primary hover:underline">
                {t.mp.account.viewAllOrders} →
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted">
                <p>{ar ? "لا توجد طلبات مسجلة في حسابك بعد." : "No orders recorded on your account yet."}</p>
                <Link href="/products" className="btn-secondary mt-3 px-4 py-1.5 text-xs">
                  {t.cart.browse}
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-edge text-xs">
                {recentOrders.map((ord) => (
                  <li key={ord.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-foreground">{ord.orderNumber}</p>
                      <p className="text-[0.68rem] text-muted">{dateFmt.format(ord.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="badge-neutral">{ord.status}</span>
                      <span className="font-extrabold tabular-nums">
                        {formatCents(ord.totalCents, locale)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Wallet Summary Panel (Real Wallet Query + Honest Demo Disclosure) */}
        <section className="mp-card p-4 sm:p-5 lg:col-span-3 flex flex-col justify-between">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-extrabold">{t.mp.account.walletSummaryTitle}</h2>
              <span className="badge-champagne">{ar ? "معاينة" : "Preview"}</span>
            </div>
            <p className="mt-2 text-2xl font-black tabular-nums">
              {formatCents(wallet.balanceCents, locale)}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">{t.walletHub.heroNote}</p>
          </div>
          <Link href="/account/wallet" className="btn-secondary mt-4 w-full py-2 text-xs">
            {t.mp.account.cardWalletTitle} →
          </Link>
        </section>

        {/* Security Status Panel */}
        <section className="mp-card p-4 sm:p-5 lg:col-span-3 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-extrabold">{t.mp.account.securityStatusTitle}</h2>
            <ul className="mt-3 space-y-2 text-xs">
              <li className="flex items-center justify-between">
                <span className="text-muted">{t.auth.email}</span>
                <span className={user.emailVerifiedAt ? "badge-green" : "badge-red"}>
                  {user.emailVerifiedAt ? "✓" : "!"}
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted">{t.auth.password}</span>
                <span className={user.passwordLoginEnabled ? "badge-green" : "badge-neutral"}>
                  {user.passwordLoginEnabled ? (ar ? "مفعّل" : "Active") : "OAuth"}
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted">Google</span>
                <span className={user.googleLinked ? "badge-green" : "badge-neutral"}>
                  {user.googleLinked ? (ar ? "مرتبط" : "Linked") : "—"}
                </span>
              </li>
            </ul>
          </div>
          <a href="#security" className="btn-secondary mt-4 w-full py-2 text-xs">
            {t.mp.account.cardSecurityTitle}
          </a>
        </section>
      </div>

      {/* Digital Delivery & Saved Preferences Row */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section id="delivery-addresses" className="mp-card scroll-mt-28 p-4 sm:p-5">
          <h2 className="text-sm font-extrabold sm:text-base">
            ⚡ {t.mp.account.addressesInfoTitle}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted sm:text-sm">
            {t.mp.account.addressesInfoDesc}
          </p>
        </section>

        <section id="preferences" className="mp-card scroll-mt-28 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold sm:text-base">
                🌐 {t.mp.account.preferencesTitle}
              </h2>
              <p className="mt-1 text-xs text-muted">{t.mp.account.preferencesDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              <LanguageToggle />
              <ThemeToggle />
            </div>
          </div>
        </section>
      </div>

      <AlertBanner tone="info">
        {ar
          ? "القيم المعروضة في وضع المعاينة لا تمثل أموالاً حقيقية قابلة للسحب."
          : "Preview balances do not represent real funds or withdrawable deposits."}
      </AlertBanner>

      {/* ================================================================ */}
      {/* PROFILE, PASSWORD, 2FA & ACTIVE SESSIONS                         */}
      {/* ================================================================ */}
      <section id="profile-settings" className="mp-card scroll-mt-28 p-5 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-edge pb-4">
          <div>
            <h2 className="text-lg font-extrabold">{t.mp.account.cardSettingsTitle}</h2>
            <p className="mt-0.5 text-xs text-muted sm:text-sm">
              {ar
                ? "حدّث بيانات حسابك وإعدادات تسجيل الدخول والمصادقة الثنائية."
                : "Manage your profile details, password, two-factor shield, and active sessions."}
            </p>
          </div>
          <span className="badge-neutral">{fill(t.auth.memberSince, { date: createdDate })}</span>
        </div>

        <AccountProfileForm
          initialName={user.displayName}
          email={user.email}
          emailVerified={Boolean(user.emailVerifiedAt)}
          googleLinked={user.googleLinked}
          passwordLoginEnabled={user.passwordLoginEnabled}
        />

        <div id="security" className="scroll-mt-28 space-y-6 border-t border-edge pt-6">
          <AccountPasswordForm enabled={user.passwordLoginEnabled} />
          <TwoFactorCard />
        </div>

        <div id="devices" className="scroll-mt-28 border-t border-edge pt-6">
          <AccountSessions />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-edge pt-5">
          <p className="text-xs text-muted">{fill(t.auth.memberSince, { date: createdDate })}</p>
          <SignOutButton />
        </div>
      </section>
    </div>
  );
}
