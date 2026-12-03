import Link from "next/link";
import type { ReactNode } from "react";

/**
 * E-Vora design-system primitives.
 *
 * The tokens in `globals.css` (surfaces, borders, text, status colours) are the
 * single source of truth; these components only compose them so a page never
 * needs a raw hex value. Everything here is presentation-only: no data access,
 * no business logic, no client state — so adopting a primitive can never change
 * behaviour.
 *
 * Dark and light are both first-class: every surface below resolves through
 * `var(--*)`, which is why the same component reads correctly in either theme.
 */

type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

const badgeTones: Record<Tone, string> = {
  neutral: "border-edge bg-raised text-muted",
  brand: "border-champagne/40 bg-champagne/12 text-champagne",
  success: "border-accent-green/40 bg-accent-green/12 text-accent-green",
  warning: "border-champagne/45 bg-champagne/12 text-champagne",
  danger: "border-accent-red/40 bg-accent-red/12 text-accent-red",
  info: "border-dawn-violet/40 bg-dawn-violet/12 text-dawn-violet",
};

const alertTones: Record<Tone, string> = {
  neutral: "border-edge bg-raised",
  brand: "border-champagne/40 bg-champagne/10",
  success: "border-accent-green/40 bg-accent-green/10",
  warning: "border-champagne/45 bg-champagne/10",
  danger: "border-accent-red/40 bg-accent-red/10",
  info: "border-dawn-violet/40 bg-dawn-violet/10",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.68rem] font-bold leading-none ${badgeTones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/** A themed surface. `as` keeps semantic elements without a wrapper div. */
export function Card({
  children,
  className = "",
  as: Tag = "div",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "li";
  padded?: boolean;
}) {
  return (
    <Tag className={`mp-card ${padded ? "p-4 sm:p-5" : ""} ${className}`}>{children}</Tag>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && (
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-edge bg-raised text-base">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-sm font-extrabold sm:text-base">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** KPI / statistics tile used across the account, seller and admin surfaces. */
export function StatTile({
  label,
  value,
  hint,
  tone = "neutral",
  icon,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
}) {
  return (
    <div className="mp-card flex flex-col justify-between gap-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.7rem] font-bold uppercase tracking-wide text-muted">{label}</span>
        {icon ? (
          <span aria-hidden="true" className="text-base">
            {icon}
          </span>
        ) : (
          <Badge tone={tone}>•</Badge>
        )}
      </div>
      <p className="text-xl font-extrabold tabular-nums sm:text-2xl">{value}</p>
      {hint && <p className="text-[0.7rem] text-muted">{hint}</p>}
    </div>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
  icon,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div role="status" className={`rounded-xl border px-3.5 py-3 text-sm ${alertTones[tone]}`}>
      <div className="flex items-start gap-2.5">
        {icon && (
          <span aria-hidden="true" className="text-base leading-none">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          {title && <p className="font-extrabold">{title}</p>}
          {children && <div className={`text-xs text-muted ${title ? "mt-0.5" : ""}`}>{children}</div>}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon = "🗂️",
  title,
  description,
  actionHref,
  actionLabel,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="mp-card flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span aria-hidden="true" className="text-3xl">
        {icon}
      </span>
      <p className="text-sm font-extrabold sm:text-base">{title}</p>
      {description && <p className="max-w-md text-xs text-muted">{description}</p>}
      {actionHref && actionLabel && (
        <Link href={actionHref} className="btn-primary mt-2 min-h-10 px-4 py-2 text-xs">
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

/** Dashboard chrome: a sidebar of sections that stacks above the content on mobile. */
export function DashboardShell({
  nav,
  children,
}: {
  nav: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
      <div className="min-w-0 lg:sticky lg:top-28 lg:self-start">{nav}</div>
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}
