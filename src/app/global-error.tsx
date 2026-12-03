"use client";

/**
 * Root-level failure boundary: replaces the whole root layout, so it cannot
 * rely on any provider, stylesheet, or server render — everything it needs is
 * inline here. Bilingual (Arabic first) to match the app default.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const message =
    error instanceof Error && error.message ? error.message.slice(0, 300) : null;

  return (
    <html lang="ar" dir="rtl">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          background: "#0b0f19",
          color: "#e5e7eb",
        }}
      >
        <div
          role="alert"
          style={{
            maxWidth: 560,
            width: "100%",
            textAlign: "center",
            background: "#111827",
            border: "1px solid #1f2937",
            borderRadius: 16,
            padding: "32px 24px",
          }}
        >
          <div style={{ fontSize: 40 }} aria-hidden="true">
            ⚠️
          </div>
          <h1 style={{ margin: "12px 0 0", fontSize: 22, fontWeight: 800 }}>
            حدث خطأ غير متوقع
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 14, fontWeight: 600, color: "#9ca3af" }} dir="ltr">
            Something went wrong — the app could not finish loading
          </p>
          <p style={{ margin: "14px auto 0", maxWidth: 440, fontSize: 13, lineHeight: 1.7, color: "#9ca3af" }}>
            بياناتك سليمة ولم تتأثر. أعد المحاولة، أو عد إلى الصفحة الرئيسية.
          </p>
          {message && (
            <pre
              dir="ltr"
              style={{
                margin: "14px auto 0",
                maxWidth: 440,
                overflowX: "auto",
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid #1f2937",
                background: "#0b0f19",
                color: "#6b7280",
                fontSize: 11,
                textAlign: "left",
              }}
            >
              {message}
            </pre>
          )}
          <div
            style={{
              marginTop: 24,
              display: "flex",
              gap: 10,
              justifyContent: "center",
              flexWrap: "wrap",
          }}
          >
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: 44,
                padding: "0 24px",
                borderRadius: 10,
                border: "none",
                background: "#dc2626",
                color: "#fff",
                fontSize: 14,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              إعادة المحاولة · Try again
            </button>
            {/* Full reload is intentional: global-error runs when the root
                layout itself failed, so the client router must not be
                trusted to complete the navigation. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                minHeight: 44,
                display: "inline-flex",
                alignItems: "center",
                padding: "0 24px",
                borderRadius: 10,
                border: "1px solid #374151",
                color: "#e5e7eb",
                fontSize: 14,
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              الصفحة الرئيسية · Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
