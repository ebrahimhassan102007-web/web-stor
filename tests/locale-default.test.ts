import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { dirFor, dictionaries, isLocale, LOCALE_COOKIE } from "../src/lib/i18n/dictionary";
import { resolveLocale } from "../src/lib/i18n/resolve-locale";

const cwd = process.cwd();
const readSrc = (rel: string) => readFileSync(path.join(cwd, rel), "utf8");

/** Comments name the rule they explain, so strip them before scanning code. */
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("a first-time visitor gets Arabic when no locale cookie exists", () => {
  assert.equal(resolveLocale(undefined), "ar");
});

test("an invalid locale cookie safely falls back to Arabic", () => {
  assert.equal(resolveLocale("fr"), "ar");
  assert.equal(resolveLocale("EN"), "ar");
});

test("an explicit saved English choice is respected", () => {
  assert.equal(resolveLocale("en"), "en");
});

test("an explicit saved Arabic choice is respected", () => {
  assert.equal(resolveLocale("ar"), "ar");
});

/** Scenario 4 + 5: a browser language must never decide the default. */
test("browser-language-looking values still resolve to Arabic", () => {
  for (const value of [
    undefined,
    null,
    "",
    "en-GB",
    "en-US",
    "en-US,en;q=0.9",
    "ar-EG",
    "ar",
    "ar-EG,ar;q=0.9,en-US;q=0.8",
  ]) {
    assert.equal(resolveLocale(value), "ar", `resolveLocale(${String(value)})`);
  }
  // Directions follow the resolved locale, not the browser.
  assert.equal(dirFor(resolveLocale("en")), "ltr");
  assert.equal(dirFor(resolveLocale("ar")), "rtl");
  assert.equal(dirFor(resolveLocale(undefined)), "rtl");
});

test("the interface language never follows the browser or the device", () => {
  // The server resolver must not read Accept-Language (or any header) to pick
  // a locale: an English Windows/Chrome visitor still lands on Arabic.
  const server = stripComments(readSrc("src/lib/i18n/server.ts"));
  assert.ok(!/accept-language/i.test(server), "server must not read accept-language");
  assert.ok(!/headers\s*\(\s*\)/.test(server), "server must not read request headers");
  assert.match(server, /resolveLocale\(cookieValue\)/);

  const resolver = stripComments(readSrc("src/lib/i18n/resolve-locale.ts"));
  assert.ok(!/accept-language|navigator/i.test(resolver));
  assert.match(resolver, /"ar"/);

  // …and nothing on the client sniffs the browser language either.
  for (const file of [
    "src/components/locale-provider.tsx",
    "src/components/preference-toggles.tsx",
    "src/components/header.tsx",
    "src/app/layout.tsx",
  ]) {
    const source = stripComments(readSrc(file));
    assert.ok(!/navigator\.language/.test(source), `${file} must not sniff navigator.language`);
    assert.ok(!/navigator\.languages/.test(source), `${file} must not sniff navigator.languages`);
  }
});

test("locale is persisted and the document direction is rendered by the server", () => {
  const provider = readSrc("src/components/locale-provider.tsx");
  // A stored choice survives restarts: one-year cookie, mirrored for the client.
  assert.ok(
    provider.includes(
      "`${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}",
    ),
    "the switcher must persist the locale in a long-lived cookie",
  );
  assert.match(provider, /localStorage\.setItem\(LOCALE_COOKIE, next\)/);
  assert.match(provider, /router\.refresh\(\)/);
  // Client context default matches the server default instead of English.
  assert.match(provider, /locale: "ar"/);
  assert.equal(LOCALE_COOKIE, "evora_locale");

  // Direction is an attribute on <html>, not a text-align trick.
  const layout = readSrc("src/app/layout.tsx");
  assert.match(layout, /lang=\{locale\}/);
  assert.match(layout, /dir=\{dirFor\(locale\)\}/);

  // Both dictionaries are complete and Arabic is real Arabic script.
  assert.ok(isLocale("ar") && isLocale("en"));
  assert.match(dictionaries.ar.meta.title, /[\u0600-\u06FF]/);
  assert.match(dictionaries.en.meta.title, /[A-Za-z]/);
});

/** Scenario 1-3 in UI terms: the switcher exists once and stays reachable. */
test("the language switcher is reachable and localised", () => {
  const toggles = readSrc("src/components/preference-toggles.tsx");
  assert.match(toggles, /setLocale\("en"\)/);
  assert.match(toggles, /setLocale\("ar"\)/);
  assert.match(toggles, /aria-pressed/);
  // Header + account preferences reuse the same component; no second switcher.
  assert.match(readSrc("src/components/header.tsx"), /<LanguageToggle \/>/);
  assert.match(readSrc("src/app/account/page.tsx"), /LanguageToggle/);
});
