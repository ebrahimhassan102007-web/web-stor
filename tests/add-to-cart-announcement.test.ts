/**
 * Accessibility regression: the add-to-cart state (busy / added) must be
 * announced through a polite live region, and errors must keep role="alert".
 * Static check on the component source, in the same style as the other
 * source-level guards in this suite.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const source = readFileSync(path.join(process.cwd(), "src/components/add-to-cart.tsx"), "utf8");

test("add-to-cart exposes its busy and added state through a polite live region", () => {
  assert.match(source, /role="status"/, "a role=status region must exist");
  assert.match(source, /aria-live="polite"/, "the region must be polite, not assertive");
  assert.match(source, /state === "busy" \? t\.add\.adding : state === "added" \? t\.add\.added : ""/,
    "the region must carry the busy and added messages");
});

test("add-to-cart keeps the error message as an alert", () => {
  assert.match(source, /role="alert"/, "errors must stay role=alert");
});

test("the live region is visually hidden, not removed from the layout", () => {
  assert.match(source, /className="sr-only"/);
});
