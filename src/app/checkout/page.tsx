"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { csrfFetch } from "@/lib/security/csrf-client";
import { HoneypotField } from "@/components/honeypot-field";
import { HONEYPOT_FIELD } from "@/lib/security/honeypot";
import { formatCents } from "@/lib/money";
import { useCart } from "@/components/cart-provider";
import { useI18n } from "@/components/locale-provider";
import { AlertBanner, BreadcrumbNav, EmptyStateBox, StepIndicator } from "@/components/ui/marketplace";
import { fill, locName } from "@/lib/i18n/dictionary";
import { computeCheckoutStep } from "@/lib/checkout-steps";

type SummaryLine = {
  id: number;
  quantity: number;
  lineTotalCents: number;
  inputValue: string | null;
  /** Flat GET /api/cart contract (see `CartLine` in `@/lib/cart`). */
  name: string;
  nameAr: string;
  icon: string;
};

export default function CheckoutPage() {
  const router = useRouter();
  const { refresh: refreshBadge } = useCart();
  const { locale, t } = useI18n();
  const isAr = locale === "ar";

  const [lines, setLines] = useState<SummaryLine[]>([]);
  const [subtotalCents, setSubtotalCents] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const [hp, setHp] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<"demo" | "wallet">("demo");
  const [promoCode, setPromoCode] = useState("");
  const [promoPreview, setPromoPreview] = useState<{
    discountCents: number;
    totalCents: number;
  } | null>(null);
  const [promoMsg, setPromoMsg] = useState("");

  const [form, setForm] = useState({
    customerName: "",
    email: "",
    addressLine1: "",
    city: "",
    postalCode: "",
    country: "",
  });

  useEffect(() => {
    Promise.all([
      fetch("/api/cart", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/auth/session", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([cartBody, sessionBody]) => {
        if (cartBody?.ok) {
          setLines(cartBody.data.items);
          setSubtotalCents(cartBody.data.subtotalCents);
        }
        const u = sessionBody?.data?.user as
          | { displayName?: string | null; email?: string | null }
          | null
          | undefined;
        if (u) {
          setForm((prev) => ({
            ...prev,
            customerName: prev.customerName || u.displayName || "",
            email: prev.email || u.email || "",
          }));
        }
      })
      .catch(() => setError(t.checkout.errLoad))
      .finally(() => setLoading(false));
  }, [t.checkout.errLoad]);

  // Live visual step progression (1..4 on Checkout, Step 5 on Confirmation),
  // computed by the unit-tested helper in `@/lib/checkout-steps`.
  const activeStep = computeCheckoutStep(form, submitting);

  const steps = [
    { label: t.mp.checkout.step1 },
    { label: t.mp.checkout.step2 },
    { label: t.mp.checkout.step3 },
    { label: t.mp.checkout.step4 },
    { label: t.mp.checkout.step5 },
  ];

  async function applyPromo() {
    setPromoMsg("");
    if (!promoCode.trim()) {
      setPromoPreview(null);
      return;
    }
    const res = await csrfFetch("/api/promo/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ promoCode }),
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.ok) {
      setPromoPreview({
        discountCents: body.data.discountCents,
        totalCents: body.data.totalCents,
      });
      setPromoMsg(isAr ? "تم تطبيق كود الخصم بنجاح." : "Promo code applied.");
    } else {
      setPromoPreview(null);
      setPromoMsg(isAr ? "الكود غير صالح أو غير متاح." : "Promo code is invalid or ineligible.");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNameErr("");
    setEmailErr("");

    let hasClientErr = false;
    if (form.customerName.trim().length < 2) {
      setNameErr(t.checkout.errName);
      hasClientErr = true;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setEmailErr(t.checkout.errEmail);
      hasClientErr = true;
    }
    if (hasClientErr) return;

    setSubmitting(true);
    try {
      const res = await csrfFetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          paymentMethod,
          promoCode: promoCode || undefined,
          [HONEYPOT_FIELD]: hp,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.ok) {
        await refreshBadge();
        const ref = encodeURIComponent(body.data.orderNumber);
        router.push(`/checkout/success?order=${ref}`);
        return;
      }
      const code = body?.error;
      if (code === "CHECKOUT_DISABLED") setError(t.checkout.disabled);
      else if (code === "RATE_LIMITED") setError(t.checkout.errRateLimited);
      else if (code === "INSUFFICIENT_FUNDS") {
        setError(
          isAr
            ? "رصيد المحفظة غير كافٍ لإتمام هذا الطلب."
            : "Insufficient wallet balance for this order.",
        );
      } else if (code === "AUTH_REQUIRED") {
        setError(
          isAr
            ? "يلزم تسجيل الدخول للدفع من المحفظة."
            : "Sign in to pay with your E-Vora wallet.",
        );
      } else if (code === "INSUFFICIENT_STOCK") {
        setError(t.checkout.errGeneric);
      } else {
        setError(t.checkout.errGeneric);
      }
    } catch {
      setError(t.checkout.errNetwork);
    } finally {
      setSubmitting(false);
    }
  }

  const finalTotalCents = promoPreview?.totalCents ?? subtotalCents;

  if (loading) {
    return (
      <div className="shell py-6 sm:py-8">
        <div className="skeleton mb-5 h-12 w-full" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="skeleton h-96 w-full lg:col-span-7" />
          <div className="skeleton h-72 w-full lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="shell py-8">
        <EmptyStateBox
          icon="🛍️"
          title={t.checkout.nothingTitle}
          description={t.checkout.nothingText}
          actionHref="/products"
          actionLabel={t.cart.browse}
        />
      </div>
    );
  }

  return (
    <div className="shell py-5 sm:py-7 space-y-5">
      <BreadcrumbNav
        items={[
          { label: t.nav.home, href: "/" },
          { label: `${t.cart.title} ${t.cart.titleAccent}`, href: "/cart" },
          { label: `${t.checkout.title} ${t.checkout.titleAccent}` },
        ]}
        ariaLabel={t.a11y.breadcrumb}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
          {t.checkout.title} <span className="text-primary">{t.checkout.titleAccent}</span>
        </h1>
        <span className="badge-green">🔒 {t.checkout.encrypted}</span>
      </div>

      {/* 5-Step Checkout Progress Bar (Requirement 9) */}
      <StepIndicator steps={steps} currentStep={activeStep} ariaLabel={t.a11y.progress} />

      <AlertBanner tone="warning">{t.checkout.demoNote}</AlertBanner>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <form onSubmit={onSubmit} noValidate className="space-y-4 lg:col-span-7">
          <HoneypotField value={hp} onChange={setHp} />

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-xs font-semibold text-primary sm:text-sm"
            >
              {error}
            </div>
          )}

          {/* Step 1: Customer Information */}
          <section className="mp-card space-y-4 p-4 sm:p-5">
            <h2 className="border-b border-edge pb-2.5 text-sm font-extrabold sm:text-base">
              {t.mp.checkout.section1Title}
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="checkout-name" className="mb-1 block text-xs font-bold">
                  {t.checkout.fullName} *
                </label>
                <input
                  id="checkout-name"
                  required
                  minLength={2}
                  maxLength={128}
                  autoComplete="name"
                  aria-invalid={Boolean(nameErr)}
                  value={form.customerName}
                  onChange={(e) => {
                    setForm({ ...form, customerName: e.target.value });
                    if (nameErr) setNameErr("");
                  }}
                  placeholder={t.checkout.namePlaceholder}
                  className="input-dark"
                />
                {nameErr && (
                  <p role="alert" className="mt-1 text-xs font-semibold text-primary">
                    {nameErr}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="checkout-email" className="mb-1 block text-xs font-bold">
                  {t.checkout.email} *
                </label>
                <input
                  id="checkout-email"
                  type="email"
                  dir="ltr"
                  required
                  maxLength={254}
                  autoComplete="email"
                  aria-invalid={Boolean(emailErr)}
                  value={form.email}
                  onChange={(e) => {
                    setForm({ ...form, email: e.target.value });
                    if (emailErr) setEmailErr("");
                  }}
                  placeholder={t.checkout.emailPlaceholder}
                  className="input-dark"
                />
                {emailErr && (
                  <p role="alert" className="mt-1 text-xs font-semibold text-primary">
                    {emailErr}
                  </p>
                )}
              </div>
            </div>
            <p className="text-xs text-muted">{t.checkout.emailHint}</p>
          </section>

          {/* Step 2: Digital Delivery & Optional Billing Address */}
          <section className="mp-card space-y-3.5 p-4 sm:p-5">
            <div>
              <h2 className="text-sm font-extrabold sm:text-base">
                {t.mp.checkout.section2Title}
              </h2>
              <p className="mt-0.5 text-xs text-muted">{t.mp.checkout.section2Desc}</p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="checkout-addr1" className="mb-1 block text-xs font-bold">
                  {t.mp.checkout.addressLine1}
                </label>
                <input
                  id="checkout-addr1"
                  maxLength={256}
                  autoComplete="street-address"
                  value={form.addressLine1}
                  onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                  placeholder={t.mp.checkout.addressPlaceholder}
                  className="input-dark"
                />
              </div>
              <div>
                <label htmlFor="checkout-city" className="mb-1 block text-xs font-bold">
                  {t.mp.checkout.city}
                </label>
                <input
                  id="checkout-city"
                  maxLength={128}
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="input-dark"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="checkout-country" className="mb-1 block text-xs font-bold">
                    {t.mp.checkout.country}
                  </label>
                  <input
                    id="checkout-country"
                    maxLength={128}
                    autoComplete="country-name"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="input-dark"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-zip" className="mb-1 block text-xs font-bold">
                    {t.mp.checkout.postalCode}
                  </label>
                  <input
                    id="checkout-zip"
                    dir="ltr"
                    maxLength={32}
                    autoComplete="postal-code"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    className="input-dark"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Step 3: Payment Mode & Promo Code */}
          <section className="mp-card space-y-4 p-4 sm:p-5">
            <h2 className="border-b border-edge pb-2.5 text-sm font-extrabold sm:text-base">
              {t.mp.checkout.section3Title}
            </h2>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition ${
                  paymentMethod === "demo"
                    ? "border-primary bg-primary/[0.06]"
                    : "border-edge bg-raised/40 hover:border-strong"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === "demo"}
                  onChange={() => setPaymentMethod("demo")}
                  className="mt-0.5 accent-red-600"
                />
                <div>
                  <span className="block font-extrabold text-foreground">
                    {isAr ? "وضع تجريبي (معاينة مجانية)" : "Demo checkout (unpaid preview)"}
                  </span>
                  <span className="mt-0.5 block text-muted">
                    {t.mp.checkout.demoMethodDesc}
                  </span>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition ${
                  paymentMethod === "wallet"
                    ? "border-primary bg-primary/[0.06]"
                    : "border-edge bg-raised/40 hover:border-strong"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === "wallet"}
                  onChange={() => setPaymentMethod("wallet")}
                  className="mt-0.5 accent-red-600"
                />
                <div>
                  <span className="block font-extrabold text-foreground">
                    {isAr ? "محفظة E-Vora (USD)" : "E-Vora Wallet (USD)"}
                  </span>
                  <span className="mt-0.5 block text-muted">
                    {t.mp.checkout.walletMethodDesc}
                  </span>
                </div>
              </label>
            </div>

            <div>
              <label htmlFor="promo" className="mb-1 block text-xs font-bold">
                {isAr ? "كود الخصم الترويجي" : "Promo code"}
              </label>
              <div className="flex gap-2">
                <input
                  id="promo"
                  dir="ltr"
                  maxLength={32}
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="WELCOME10"
                  className="input-dark font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => void applyPromo()}
                  className="btn-secondary shrink-0 px-4 text-xs"
                >
                  {isAr ? "تطبيق" : "Apply"}
                </button>
              </div>
              {promoMsg && <p className="mt-1 text-xs text-muted">{promoMsg}</p>}
            </div>
          </section>

          {/* Step 4: Final Review & Submit */}
          <section className="mp-card space-y-3 p-4 sm:p-5">
            <h2 className="text-sm font-extrabold sm:text-base">
              {t.mp.checkout.section4Title}
            </h2>
            <p className="text-xs text-muted">{t.mp.checkout.reviewNotice}</p>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary min-h-12 w-full py-3 text-sm sm:text-base"
            >
              {submitting
                ? t.checkout.placing
                : fill(t.checkout.placeOrder, {
                    total: formatCents(finalTotalCents, locale),
                  })}
            </button>
            <p className="text-center text-[0.72rem] text-muted">{t.checkout.footnote}</p>
          </section>
        </form>

        {/* Right Sticky Order Review Sidebar */}
        <aside className="mp-card p-5 lg:sticky lg:top-28 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between border-b border-edge pb-2.5">
            <h2 className="text-base font-extrabold">{t.checkout.yourOrder}</h2>
            <Link href="/cart" className="text-xs font-bold text-primary hover:underline">
              {isAr ? "تعديل السلة" : "Edit cart"}
            </Link>
          </div>

          <ul className="divide-y divide-edge text-xs sm:text-sm">
            {lines.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    <span aria-hidden="true" className="me-1.5">{l.icon}</span>
                    {locName(l, locale)}{" "}
                    <span className="text-muted">× {l.quantity}</span>
                  </p>
                  {l.inputValue && (
                    <p className="mt-0.5 font-mono text-[0.7rem] text-muted">
                      → {l.inputValue}
                    </p>
                  )}
                </div>
                <span className="shrink-0 font-bold tabular-nums">
                  {formatCents(l.lineTotalCents, locale)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="space-y-2 border-t border-edge pt-3 text-xs sm:text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">{t.cart.subtotal}</dt>
              <dd className="font-semibold tabular-nums">{formatCents(subtotalCents, locale)}</dd>
            </div>
            {promoPreview && promoPreview.discountCents > 0 && (
              <div className="flex justify-between text-success">
                <dt>{isAr ? "الخصم" : "Promo discount"}</dt>
                <dd className="font-bold tabular-nums">
                  -{formatCents(promoPreview.discountCents, locale)}
                </dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted">{t.cart.delivery}</dt>
              <dd className="font-semibold text-success">{t.cart.instantFree}</dd>
            </div>
            <div className="flex justify-between border-t border-edge pt-2.5 text-base font-black">
              <dt>{t.cart.total}</dt>
              <dd className="tabular-nums text-primary">
                {formatCents(finalTotalCents, locale)}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
