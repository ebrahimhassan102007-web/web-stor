import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { orderExistsByNumber } from "@/lib/catalog";
import { OrderDeliveryReveal } from "@/components/order-delivery-reveal";
import { StepIndicator } from "@/components/ui/marketplace";
import { getI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.meta.successTitle, robots: { index: false, follow: false } };
}

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order: ref } = await searchParams;
  if (!ref) notFound();

  const [exists, { t }] = await Promise.all([
    orderExistsByNumber(ref),
    getI18n(),
  ]);
  if (!exists) notFound();

  const steps = [
    { label: t.mp.checkout.step1 },
    { label: t.mp.checkout.step2 },
    { label: t.mp.checkout.step3 },
    { label: t.mp.checkout.step4 },
    { label: t.mp.checkout.step5 },
  ];

  return (
    <div className="shell max-w-3xl py-8 sm:py-12 space-y-6">
      <StepIndicator steps={steps} currentStep={5} ariaLabel={t.a11y.progress} />

      <div className="mp-card p-6 sm:p-10">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-success/40 bg-success/15 text-xl font-black text-success">
            ✓
          </div>
          <div>
            <p className="font-mono text-xs font-bold text-muted">{ref}</p>
            <h1 className="text-xl font-extrabold sm:text-2xl">
              {t.success.title} <span className="text-success">{t.success.titleAccent}</span>
            </h1>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-muted">{t.success.thanksLine}</p>

        <OrderDeliveryReveal orderId={ref} />

        <div className="mt-6 rounded-lg border border-edge bg-raised/50 p-4">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted">
            {t.success.privacyTitle}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted sm:text-sm">
            {t.success.privacyText}
          </p>
        </div>

        <p className="mt-5 text-xs text-muted">{t.success.saveNote}</p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/account/orders" className="btn-primary text-xs sm:text-sm">
            {t.mp.orders.centerTitle}
          </Link>
          <Link href="/products" className="btn-secondary text-xs sm:text-sm">
            {t.success.continueShopping}
          </Link>
          <Link href="/" className="btn-ghost text-xs sm:text-sm">
            {t.success.backHome}
          </Link>
        </div>
      </div>
    </div>
  );
}
