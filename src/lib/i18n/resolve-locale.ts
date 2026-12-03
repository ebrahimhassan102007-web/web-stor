import { isLocale, type Locale } from "./dictionary";

/**
 * Arabic is the first-visit default. The locale cookie is the only signal
 * allowed to override it, so browser Accept-Language can never switch a
 * first-time visitor into English unexpectedly.
 */
export function resolveLocale(cookieValue: unknown): Locale {
  return isLocale(cookieValue) ? cookieValue : "ar";
}
