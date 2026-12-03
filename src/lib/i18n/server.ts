import "server-only";
import { cookies } from "next/headers";
import {
  dictionaries,
  LOCALE_COOKIE,
  THEME_COOKIE,
  type Dict,
  type Locale,
  type Theme,
} from "./dictionary";
import { resolveLocale } from "./resolve-locale";

/**
 * Resolves the active locale for this request:
 *  1. the explicit `evora_locale` cookie (set by the language toggle), else
 *  2. Arabic for every first-time visitor, regardless of browser language.
 *
 * English is used only after the visitor explicitly selects it.
 */
export async function getLocale(): Promise<Locale> {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  return resolveLocale(cookieValue);
}

/** Resolves the active theme (dark unless the cookie says light). */
export async function getTheme(): Promise<Theme> {
  const cookieValue = (await cookies()).get(THEME_COOKIE)?.value;
  return cookieValue === "light" ? "light" : "dark";
}

/** Convenience: `{ locale, t }` for server components. */
export async function getI18n(): Promise<{ locale: Locale; t: Dict }> {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale] };
}
