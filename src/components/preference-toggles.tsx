"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "./locale-provider";
import { THEME_COOKIE, type Theme } from "@/lib/i18n/dictionary";

const THEME_SYNC_EVENT = "evora:theme-change";

function subscribeTheme(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(THEME_SYNC_EVENT, onStoreChange);
  return () => window.removeEventListener(THEME_SYNC_EVENT, onStoreChange);
}

/** AR / EN segmented language switch (persisted in a cookie). */
export function LanguageToggle() {
  const { locale, setLocale, switching, t } = useI18n();

  const btn = (active: boolean) =>
    `rounded-md px-2 py-1 text-xs font-bold transition-colors duration-[var(--dur-press)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--focus-ring)] ${
      active
        ? "bg-primary text-white shadow-xs"
        : "text-muted hover:text-foreground"
    }`;

  return (
    <div
      className={`inline-flex items-center gap-0.5 rounded-lg border border-edge bg-card p-0.5 text-foreground ${
        switching ? "opacity-60" : ""
      }`}
      role="group"
      aria-label={t.nav.languageToggle}
    >
      <button
        type="button"
        onClick={() => setLocale("en")}
        aria-pressed={locale === "en"}
        className={btn(locale === "en")}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLocale("ar")}
        aria-pressed={locale === "ar"}
        className={btn(locale === "ar")}
      >
        عربي
      </button>
    </div>
  );
}

/** ☀️ / 🌙 theme switch (persisted in a cookie, synced across all instances). */
export function ThemeToggle({ initialTheme = "dark" }: { initialTheme?: Theme }) {
  const { t } = useI18n();
  const theme = useSyncExternalStore<Theme>(
    subscribeTheme,
    () => {
      const dom = document.documentElement.dataset.theme;
      return dom === "light" || dom === "dark" ? dom : initialTheme;
    },
    () => initialTheme,
  );

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    try {
      localStorage.setItem(THEME_COOKIE, next);
    } catch {
      // storage unavailable — cookie alone is enough.
    }
    window.dispatchEvent(new CustomEvent<Theme>(THEME_SYNC_EVENT, { detail: next }));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      data-testid="theme-toggle"
      aria-label={theme === "dark" ? t.theme.toLight : t.theme.toDark}
      className="btn-icon group h-9 w-9 text-foreground tap"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-[1.1rem] w-[1.1rem] text-muted transition-colors group-hover:text-primary"
      >
        {theme === "dark" ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
          </>
        ) : (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
        )}
      </svg>
    </button>
  );
}
