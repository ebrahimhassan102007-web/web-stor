import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Premium motion system contract.
 *
 * The motion layer is CSS-only on purpose: it must not ship a JS animation
 * runtime, it must stay on the compositor (transform/opacity only), and every
 * entrance must be optional for people who ask for reduced motion. These tests
 * pin the system rather than a single page, so a future edit cannot quietly
 * re-introduce a 900ms hover, a width animation or a bounce.
 */

const cwd = process.cwd();
const css = readFileSync(path.join(cwd, "src/app/globals.css"), "utf8");
const readSrc = (rel: string) => readFileSync(path.join(cwd, rel), "utf8");

/** The whole document from the premium motion layer onwards. */
const motionLayer = css.slice(css.indexOf("Premium motion layer"));
const reduceBlock = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

const durationOf = (token: string) => {
  const match = css.match(new RegExp(`--${token}:\\s*(\\d+)ms;`));
  assert.ok(match, `missing motion token --${token}`);
  return Number(match[1]);
};

test("motion scale: five documented speeds, each inside the agreed range", () => {
  const ranges: Record<string, [number, number]> = {
    "dur-micro": [120, 180],
    "dur-press": [150, 220],
    "dur-card": [180, 280],
    "dur-section": [300, 500],
    "dur-hero": [500, 800],
  };

  for (const [token, [min, max]] of Object.entries(ranges)) {
    const value = durationOf(token);
    assert.ok(value >= min && value <= max, `--${token}=${value}ms must sit in ${min}–${max}ms`);
  }

  // Easing is a decelerate curve, never a bounce/overshoot curve.
  assert.match(css, /--ease-luxe: var\(--ease-out-luxe\);/);
  assert.match(css, /--ease-out-luxe: cubic-bezier\(0\.22, 1, 0\.36, 1\);/);
  assert.match(css, /--ease-press: cubic-bezier\(0\.32, 0, 0\.32, 1\);/);
  assert.ok(!/cubic-bezier\([^)]*1\.\d+[^)]*\)/.test(motionLayer), "no overshoot easing in the motion layer");
});

test("every motion keyframe animates transform/opacity only", () => {
  const frames = motionLayer.match(/@keyframes [\w-]+ \{[\s\S]*?\n\}/g) ?? [];
  assert.ok(frames.length >= 8, "expected the motion layer keyframes to exist");

  const forbidden = ["width", "height", "margin", "padding", "top", "left", "right", "bottom"];
  for (const frame of frames) {
    const name = frame.match(/@keyframes ([\w-]+)/)?.[1];
    for (const property of forbidden) {
      assert.ok(
        !new RegExp(`(^|[\\s{;])${property}:`).test(frame),
        `@keyframes ${name} must not animate ${property}`,
      );
    }
    // Everything that moves is expressed as a composited transform.
    if (/transform:/.test(frame)) assert.match(frame, /translate3d|translateX|scale\(|rotate\(/);
  }

  // Nothing in the layer spins up a JS-driven animation loop.
  assert.ok(!/requestAnimationFrame|setInterval/.test(motionLayer));
});

test("hero: one staged entrance, badge → title → subtitle → CTA → desktop quick links", () => {
  const home = readSrc("src/app/page.tsx");

  // Five explicit steps, in reading order, with no random direction.
  for (const step of [0, 1, 2, 3, 4]) {
    assert.ok(
      home.includes(`heroStep(${step})`),
      `hero step ${step} is missing from the homepage`,
    );
  }
  assert.match(home, /const heroStep = \(step: number\)/);
  assert.match(home, /className="hero-step eyebrow-pill" style=\{heroStep\(0\)\}/);
  assert.match(home, /className="hero-step title-luxe[^"]*"[\s\S]{0,80}style=\{heroStep\(1\)\}/);

  // The hero shell itself no longer fades as a block.
  assert.ok(!home.includes('className="hero-shell rise-in'), "hero must be staged, not one block");

  // The delay is index-driven (90ms per step) and the entrance is fade + rise + hair of scale.
  assert.match(motionLayer, /\.hero-step \{[\s\S]*?animation: evora-hero-in var\(--dur-hero\) var\(--ease-luxe\) both;/);
  assert.match(motionLayer, /animation-delay: calc\(var\(--step, 0\) \* 90ms\);/);
  const heroFrame = motionLayer.match(/@keyframes evora-hero-in \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(heroFrame, /translate3d\(0, 14px, 0\) scale\(0\.994\)/);

  // Only the decorative aurora loops, slowly, and it is disabled on request.
  assert.match(motionLayer, /\.hero-aurora \{[\s\S]*?animation: evora-aurora-drift 22s/);
  assert.match(reduceBlock, /\.hero-aurora \{/);
});

test("product cards: desktop lift, touch press, restrained image zoom", () => {
  // Hover lift + press settle, both on the card transition clock.
  assert.match(
    css,
    /@utility lift \{[\s\S]*?&:hover \{[\s\S]*?translate3d\(0, -3px, 0\)[\s\S]*?&:active \{[\s\S]*?scale\(0\.995\)/,
  );

  // Touch devices never get the hover lift — they get a 0.994 press instead.
  const touchBlock = motionLayer.match(/@media \(hover: none\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(touchBlock, /\.lift:hover \{[\s\S]*?transform: none;/);
  assert.match(touchBlock, /\.lift:active \{[\s\S]*?scale\(0\.994\)/);
  assert.match(touchBlock, /\.card-media-zoom/);

  // Image zoom stays inside the 1.02–1.05 brief.
  const zoom = Number(css.match(/\.group:hover \.card-media-zoom,[\s\S]*?scale\((1\.\d+)\)/)?.[1]);
  assert.ok(zoom >= 1.02 && zoom <= 1.05, `card image zoom ${zoom} must stay between 1.02 and 1.05`);
});

test("add to cart and wishlist give a felt, non-blocking confirmation", () => {
  for (const file of ["src/components/add-to-cart.tsx", "src/components/product-card.tsx"]) {
    const source = readSrc(file);
    assert.ok(source.includes("add-success"), `${file} must confirm the add with the shared animation`);
    assert.ok(source.includes("btn-spinner"), `${file} must show a loading spinner while busy`);
    assert.ok(source.includes("add-fly"), `${file} must show the +1 confirmation chip`);
  }

  // The confirmation never disables a second click and never delays the request.
  const button = readSrc("src/components/add-to-cart.tsx");
  assert.match(button, /disabled=\{!inStock \|\| state === "busy"\}/);
  assert.ok(!/await new Promise\(|setTimeout\([^)]*\)\s*;?\s*$/m.test(button.split("async function add")[1] ?? ""));

  assert.match(motionLayer, /@keyframes evora-add-confirm/);
  assert.match(motionLayer, /@keyframes evora-heart-pop/);
  assert.match(readSrc("src/components/product-card.tsx"), /heart-pop/);
});

test("cart icon, badge and drawer react without touching layout", () => {
  const header = readSrc("src/components/header.tsx");
  assert.ok(header.includes("cart-icon-bump"), "cart icon must acknowledge a new item");
  assert.ok(header.includes("badge-pop"), "cart badge keeps its count pop");
  assert.ok(header.includes("drawer-backdrop"), "drawer backdrop must fade in");
  assert.ok(header.includes("drawer-items"), "drawer contents must settle in reading order");

  assert.match(motionLayer, /@keyframes evora-cart-bump/);
  assert.match(motionLayer, /@keyframes evora-backdrop-in/);
  assert.match(motionLayer, /@keyframes evora-drawer-item-in/);
});

test("search suggestions fade in once; rails keep native scrolling", () => {
  const omnibox = readSrc("src/components/omnibox.tsx");
  assert.ok(omnibox.includes("suggest-panel"), "inline suggestions must fade in as one panel");
  assert.ok(omnibox.includes("suggest-row"), "suggestion rows keep a plain hover");

  const rail = readSrc("src/components/ui/product-rail.tsx");
  assert.ok(rail.includes("<Reveal>"), "the rail enters with one calm reveal");
  assert.match(rail, /rail-track/);
  assert.match(rail, /snap-x snap-mandatory/);
  assert.match(rail, /overflow-x-auto/);
  assert.match(rail, /sm:overflow-x-visible/);

  // Smooth scroll is programmatic-only and never replaces touch momentum.
  assert.match(motionLayer, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.rail-track \{\s*scroll-behavior: smooth;/);
  assert.match(css, /@utility rail-track \{[\s\S]*?-webkit-overflow-scrolling: touch;[\s\S]*?overscroll-behavior-x: contain;/);
});

test("reduced motion stops the decoration, keeps every function", () => {
  for (const selector of [
    ".hero-step",
    ".media-fade",
    ".drawer-items > *",
    ".suggest-panel",
    ".cart-icon-bump",
    ".heart-pop",
    ".add-success",
    ".add-fly",
  ]) {
    assert.ok(reduceBlock.includes(selector), `reduced motion must cover ${selector}`);
  }
  assert.match(reduceBlock, /animation: none !important;/);
  assert.match(reduceBlock, /opacity: 1 !important;/);
  assert.match(reduceBlock, /transform: none !important;/);

  // The spinner is a state indicator, not decoration: it keeps moving, slower.
  assert.match(reduceBlock, /\.btn-spinner \{\s*animation-duration: 1\.6s !important;/);

  // Scroll-reveals also stand down when JavaScript is unavailable.
  assert.match(readSrc("src/app/layout.tsx"), /\.reveal,\.rise-in\{opacity:1!important;transform:none!important\}/);
});

test("the motion layer is theme-agnostic and free of new runtimes", () => {
  // No theme-specific selectors: the same timings work in light and dark.
  assert.ok(!/data-theme=/.test(motionLayer), "motion must not branch on the theme");
  assert.ok(!/#[0-9a-f]{3,8}/i.test(motionLayer.replace(/var\(--[\w-]+\)/g, "")), "motion must not hard-code colours");

  // CSS only: no animation library may be added for this.
  const pkg = JSON.parse(readSrc("package.json")) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  const all = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  for (const name of ["framer-motion", "motion", "gsap", "react-spring", "@react-spring/web", "animate.css"]) {
    assert.ok(!all.includes(name), `${name} must not be added — motion stays CSS-only`);
  }
});
