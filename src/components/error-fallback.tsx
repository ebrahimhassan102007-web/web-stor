"use client";

import Link from "next/link";

/**
 * Shared route error boundary content (`error.tsx` files are client-only).
 *
 * Deliberately self-contained: no locale hook, no context, no data fetches —
 * the very providers a page relies on may be what failed. Copy is bilingual
 * (Arabic first, matching the app default) and the technical message is
 * collapsed so support can still read it.
 */
export function ErrorFallback({
  error,
  reset,
  titleAr,
  titleEn,
}: {
  error?: unknown;
  reset?: () => void;
  titleAr?: string;
  titleEn?: string;
}) {
  const message =
    error instanceof Error && error.message ? error.message.slice(0, 300) : null;

  return (
    <div className="shell py-10 sm:py-14" role="alert">
      <div className="mp-card mx-auto max-w-lg p-6 text-center sm:p-8">
        <span className="text-4xl" aria-hidden="true">
          ⚠️
        </span>
        <h1 className="mt-3 text-lg font-extrabold tracking-tight sm:text-xl">
          {titleAr ?? "تعذّر تحميل الصفحة"}
        </h1>
        <p className="mt-1 text-sm font-semibold text-muted" dir="ltr">
          {titleEn ?? "This page failed to load"}
        </p>
        <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-muted sm:text-sm">
          حدث خطأ غير متوقع أثناء تحميل هذا القسم. بياناتك سليمة — أعد المحاولة
          أو عد إلى الصفحة الرئيسية.
        </p>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted" dir="ltr">
          Something went wrong while loading this section. Your data is safe —
          try again or go back home.
        </p>

        {message && (
          <details className="mt-4 text-start">
            <summary className="cursor-pointer text-xs font-semibold text-muted">
              تفاصيل تقنية · Technical details
            </summary>
            <pre
              dir="ltr"
              className="mt-1.5 overflow-x-auto rounded-md border border-edge bg-raised/60 p-2 text-[0.65rem] leading-relaxed text-muted"
            >
              {message}
            </pre>
          </details>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {reset && (
            <button
              type="button"
              onClick={reset}
              className="btn-primary min-h-11 px-6 py-2.5 text-sm"
            >
              إعادة المحاولة · Try again
            </button>
          )}
          <Link href="/" className="btn-secondary min-h-10 px-6 py-2 text-sm">
            الصفحة الرئيسية · Home
          </Link>
        </div>
      </div>
    </div>
  );
}
