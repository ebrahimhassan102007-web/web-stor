import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Shared E-Vora Marketplace UI Primitives (Requirement 21).
 *
 * Unifies section headers, breadcrumbs, alerts, empty states, step indicators,
 * KPI tiles and product artwork across Homepage, Catalog, Product Details,
 * Cart, Checkout, Account Center, Order Center, Wallet and Seller Central.
 */

export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actionHref,
  actionLabel,
  badge,
  isRtl = false,
}: {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: string;
  actionHref?: string;
  actionLabel?: string;
  badge?: ReactNode;
  isRtl?: boolean;
}) {
  return (
    <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2 border-b border-edge pb-2 sm:mb-4 sm:gap-3 sm:pb-2.5">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-extrabold tracking-tight sm:text-xl">{title}</h2>
          {badge}
        </div>
        {subtitle && (
          <p className="mt-0.5 hidden text-xs text-muted sm:block sm:text-sm">{subtitle}</p>
        )}
      </div>
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-primary hover:underline sm:text-sm"
        >
          {actionLabel}
          <span aria-hidden="true">{isRtl ? "←" : "→"}</span>
        </Link>
      )}
    </div>
  );
}

export function BreadcrumbNav({
  items,
  ariaLabel,
}: {
  items: { label: string; href?: string }[];
  ariaLabel?: string;
}) {
  return (
    <nav aria-label={ariaLabel} className="mb-3 text-xs text-muted">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
              {item.href && !isLast ? (
                <Link href={item.href} className="hover:text-primary hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span className={isLast ? "font-semibold text-foreground" : ""}>{item.label}</span>
              )}
              {!isLast && <span aria-hidden="true" className="text-muted/60">›</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function AlertBanner({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const styles = {
    info: "border-edge bg-raised/70 text-foreground",
    warning: "border-amber-500/35 bg-amber-500/[0.08] text-foreground",
    danger: "border-primary/35 bg-primary/[0.08] text-foreground",
    success: "border-success/35 bg-success/[0.08] text-foreground",
  }[tone];

  const icon = {
    info: "ⓘ",
    warning: "⚠",
    danger: "!",
    success: "✓",
  }[tone];

  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs leading-5 sm:items-center sm:px-4 ${styles}`}>
      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-current/25 text-[0.7rem] font-bold sm:mt-0">
          {icon}
        </span>
        <div className="min-w-0">
          {title && <strong className="me-1.5 font-bold">{title}</strong>}
          <span className="text-muted">{children}</span>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function EmptyStateBox({
  icon,
  title,
  description,
  actionHref,
  actionLabel,
  onAction,
}: {
  icon: string;
  title: string;
  description: string;
  actionHref?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="mp-card px-5 py-10 text-center sm:py-14">
      <span
        aria-hidden="true"
        className="mx-auto grid h-12 w-12 place-items-center rounded-xl border border-edge bg-raised text-2xl"
      >
        {icon}
      </span>
      <h3 className="mt-3.5 text-base font-bold sm:text-lg">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted sm:text-sm">
        {description}
      </p>
      {actionHref && actionLabel && (
        <Link href={actionHref} className="btn-primary mt-5 min-h-10 px-5 py-2 text-xs sm:text-sm">
          {actionLabel}
        </Link>
      )}
      {onAction && actionLabel && !actionHref && (
        <button type="button" onClick={onAction} className="btn-primary mt-5 min-h-10 px-5 py-2 text-xs sm:text-sm">
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function StepIndicator({
  steps,
  currentStep,
  ariaLabel,
}: {
  steps: { label: string }[];
  ariaLabel: string;
  /** 1-based current step index */
  currentStep: number;
}) {
  return (
    <ol className="mp-card grid grid-cols-2 gap-2 p-3 sm:grid-cols-5 sm:gap-1.5" aria-label={ariaLabel}>
      {steps.map((step, index) => {
        const stepNum = index + 1;
        const done = stepNum < currentStep;
        const active = stepNum === currentStep;
        return (
          <li
            key={step.label}
            aria-current={active ? "step" : undefined}
            className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-semibold ${
              active
                ? "border-primary/45 bg-primary/10 text-foreground"
                : done
                  ? "border-success/35 bg-success/[0.08] text-foreground"
                  : "border-edge bg-raised/50 text-muted"
            }`}
          >
            <span
              aria-hidden="true"
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.68rem] font-extrabold ${
                active
                  ? "bg-primary text-white"
                  : done
                    ? "bg-success text-white"
                    : "border border-edge bg-card text-muted"
              }`}
            >
              {done ? "✓" : stepNum}
            </span>
            <span className="truncate">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function getProductArtworkPath(slug: string): string | null {
  if (slug.startsWith("pubg")) return "/products/pubg.svg";
  if (slug.startsWith("free-fire")) return "/products/free-fire.svg";
  if (slug.startsWith("chatgpt")) return "/products/chatgpt.svg";
  if (slug.startsWith("gemini")) return "/products/gemini.svg";
  if (slug.startsWith("claude")) return "/products/claude.svg";
  return null;
}
