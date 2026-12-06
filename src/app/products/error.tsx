"use client";

import { ErrorFallback } from "@/components/error-fallback";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorFallback error={error} reset={reset} titleAr="تعذّر تحميل المتجر" titleEn="The store failed to load" />;
}
