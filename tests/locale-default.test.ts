import assert from "node:assert/strict";
import test from "node:test";
import { resolveLocale } from "../src/lib/i18n/resolve-locale";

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
