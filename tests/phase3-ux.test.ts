import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

test("grid product card exposes an accessible name on the compare toggle", () => {
  const src = read("src/components/product-card.tsx");
  // The grid layout's⚖ control used to be a bare emoji button; screen readers
  // must get the localized label (list layout already shows visible text).
  assert.match(
    src,
    /aria-pressed=\{isCompared\}\s*\n\s*aria-label=\{t\.mp\.card\.compare\}/,
    "compare toggle in grid layout needs aria-label next to aria-pressed",
  );
});

test("offers route has a streaming skeleton while promos load", () => {
  const file = "src/app/offers/loading.tsx";
  assert.ok(existsSync(path.join(root, file)), `${file} must exist`);
  const src = read(file);
  assert.match(src, /export default function OffersLoading/);
  assert.match(src, /skeleton/, "must reuse the shared skeleton utility");
  assert.match(src, /aria-hidden="true"/, "skeleton must be hidden from assistive tech");
});

test("cart & checkout pages consume the flat GET /api/cart contract", () => {
  // Regression pin for the crash where pages read `line.product.*` while the
  // API serves flat items (see tests/cart-contract.test.ts for the live one).
  const cart = read("src/app/cart/page.tsx");
  const checkout = read("src/app/checkout/page.tsx");
  assert.ok(
    !/line\.product\.(?!\*)/.test(cart.replace(/\/\*[\s\S]*?\*\//g, "")),
    "cart page must not dereference line.product.* outside comments",
  );
  assert.equal(checkout.includes("l.product."), false, "checkout page must stay flat");
  assert.match(cart, /unitPriceCents/, "cart page reads the flat unit price field");
  assert.match(cart, /locName\(line, locale\)/, "names come from the flat line");
  assert.match(checkout, /locName\(l, locale\)/, "checkout names come from the flat line");
});

test("honeypot geometry is clipped so checkout never gains dead horizontal scroll", () => {
  // The S-25 node keeps `-left-[9999px]` (pinned by threat-shield.test.ts);
  // the new zero-height anchor must contain that offset from the document.
  const src = read("src/components/honeypot-field.tsx");
  assert.match(
    src,
    /<div className="relative h-0 overflow-hidden">/,
    "off-screen node needs a clipping anchor",
  );
  const anchorAt = src.indexOf('relative h-0 overflow-hidden');
  // Search from the anchor: the docstring also mentions the class name.
  const nodeAt = src.indexOf("-left-[9999px]", anchorAt);
  assert.ok(anchorAt >= 0 && nodeAt > anchorAt, "anchor must wrap the off-screen node");
});

test("checkout step indicator is driven by the unit-tested helper", () => {
  const src = read("src/app/checkout/page.tsx");
  assert.match(src, /import \{ computeCheckoutStep \} from "@\/lib\/checkout-steps";/);
  assert.match(
    src,
    /computeCheckoutStep\(form, submitting\)/,
    "page must delegate step math to the helper (tested in checkout-steps.test.ts)",
  );
  assert.match(src, /StepIndicator/, "the 5-step indicator itself stays");
});
