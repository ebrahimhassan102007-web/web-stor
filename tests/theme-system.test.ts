/**
 * The theme contract.
 *
 * Both themes are real: a component may only ever paint itself through a token
 * in `globals.css`, and every token the header uses must exist in *both*
 * blocks. These tests fail if a literal colour creeps back in, which is exactly
 * how the search field ended up white in dark mode and how the header stayed
 * dark in light mode.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/app/globals.css", "utf8");
const header = readFileSync("src/components/header.tsx", "utf8");

/** The declarations of one `[data-theme="…"]` / `:root` block. */
function themeBlock(selector: string): string {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing ${selector}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`unterminated block ${selector}`);
}

/** Relative luminance of a `#rrggbb` value, 0 (black) → 1 (white). */
function luminance(hex: string): number {
  const value = hex.trim().replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value;
  assert.match(full, /^[0-9a-f]{6}$/i, `not a hex colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
}

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert.ok(match, `token ${name} is not declared`);
  return match![1]!.trim();
}

test("dark mode paints every surface dark, including the search field", () => {
  const dark = themeBlock('[data-theme="dark"]');
  for (const name of [
    "--bg-deep",
    "--bg-base",
    "--bg-raised",
    "--bg-card",
    "--mp-header-bg",
    "--mp-header-sub",
    "--mp-search-bg",
    "--mp-search-cat-bg",
    "--input-bg",
  ]) {
    const value = token(dark, name);
    assert.ok(
      luminance(value) < 0.25,
      `${name} is ${value} in dark mode — it must be a dark surface`,
    );
  }
});

test("light mode paints every surface light, including the header", () => {
  const light = themeBlock('[data-theme="light"]');
  for (const name of [
    "--bg-deep",
    "--bg-base",
    "--bg-raised",
    "--bg-card",
    "--mp-header-bg",
    "--mp-header-sub",
    "--mp-search-bg",
    "--mp-search-cat-bg",
  ]) {
    const value = token(light, name);
    assert.ok(
      luminance(value) > 0.55,
      `${name} is ${value} in light mode — it must be a light surface`,
    );
  }
  // Text on those light surfaces has to stay readable.
  for (const name of ["--mp-header-fg", "--mp-header-muted", "--mp-search-fg"]) {
    const value = token(light, name);
    assert.ok(
      luminance(value) < 0.4,
      `${name} is ${value} in light mode — text on a light surface must be dark`,
    );
  }
});

test("every header token exists in both themes", () => {
  const dark = themeBlock('[data-theme="dark"]');
  const light = themeBlock('[data-theme="light"]');
  const used = new Set([...header.matchAll(/var\((--mp-[a-z-]+)\)/g)].map((m) => m[1]!));
  assert.ok(used.size >= 6, "the header should consume the header tokens");
  for (const name of used) {
    assert.match(dark, new RegExp(`${name}:`), `${name} missing from the dark theme`);
    assert.match(light, new RegExp(`${name}:`), `${name} missing from the light theme`);
  }
});

test("the header never hardcodes white text outside the brand fill", () => {
  // `text-white` is only correct on top of the crimson fill; everywhere else the
  // chrome must use the theme token, or light mode becomes white-on-white.
  const offenders = header
    .split("\n")
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.includes("text-white"))
    .filter(({ line }) => !/bg-gradient-to-br from-primary|bg-primary/.test(line));
  assert.deepEqual(
    offenders.map(({ index, line }) => `${index + 1}: ${line.trim().slice(0, 80)}`),
    [],
    "header lines with hardcoded white text",
  );
});

test("design-system primitives stay presentation-only", () => {
  const primitives = readFileSync("src/components/ui/primitives.tsx", "utf8");
  for (const forbidden of ["use client", "fetch(", "db.", "csrf"]) {
    assert.equal(
      primitives.includes(forbidden),
      false,
      `primitives must not contain ${forbidden}`,
    );
  }
  // They must compose tokens, never literal hex colours.
  assert.equal(/#[0-9a-f]{3,6}/i.test(primitives), false, "no literal hex colours");
});
