import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CHECKOUT_DISABLED_ERROR,
  CHECKOUT_DISABLED_STATUS,
  DEMO_ORDER_STATUS,
  isPaidOrConfirmedStatus,
  resolveCheckoutMode,
} from "../src/lib/checkout-policy";

const checkoutRoute = readFileSync("src/app/api/checkout/route.ts", "utf8");
const receiptPage = readFileSync("src/app/checkout/success/page.tsx", "utf8");

test("production checkout fails closed before reading or mutating anything", () => {
  assert.equal(resolveCheckoutMode({ NODE_ENV: "production" }), "disabled");
  assert.equal(resolveCheckoutMode({ NODE_ENV: "development" }), "demo");
  assert.equal(CHECKOUT_DISABLED_STATUS, 503);
  assert.equal(CHECKOUT_DISABLED_ERROR, "CHECKOUT_DISABLED");

  const handler = checkoutRoute.slice(checkoutRoute.indexOf("export async function POST"));
  const guard = handler.indexOf("resolveCheckoutMode()");
  assert.notEqual(guard, -1);
  for (const laterOperation of [
    "guardMutatingRequest(req)",
    "readJsonBody(req",
    "getExistingCartId()",
    "recordDemoOrder(db",
  ]) {
    assert.ok(guard < handler.indexOf(laterOperation), `${laterOperation} must follow the production guard`);
  }
});

test("a disabled checkout cannot be reopened from the request body", () => {
  const handler = checkoutRoute.slice(checkoutRoute.indexOf("export async function POST"));
  const record = handler.indexOf("recordDemoOrder(db");

  // The wallet intent That may bypass a disabled checkout comes from the query
  // string alone; nothing read out of the JSON body may widen it.
  const intent = handler.slice(handler.indexOf("const walletIntent"), handler.indexOf(";", handler.indexOf("const walletIntent")));
  assert.match(intent, /searchParams\.get\("payment"\) === "wallet"/);
  assert.doesNotMatch(intent, /body|parsed|raw/);

  // The body-derived method is re-checked against the policy, and that check
  // happens before the order transaction can run.
  const bodyGate = handler.indexOf('paymentMethod !== "wallet"');
  assert.notEqual(bodyGate, -1, "a demo payment must be refused by the disabled policy");
  assert.ok(bodyGate < record, "the payment-method gate must precede recordDemoOrder");

  // A wallet intent without an account is refused, never downgraded to demo.
  const accountGate = handler.indexOf('paymentMethod === "wallet" && !accountUser');
  assert.notEqual(accountGate, -1);
  assert.match(handler.slice(accountGate, accountGate + 120), /AUTH_REQUIRED/);
  assert.ok(accountGate < record);
  assert.doesNotMatch(handler, /paymentMethod\s*=\s*"demo"/);
});

test("demo checkout requires an explicitly safe environment (S-11)", () => {
  // Staging with NODE_ENV unset but a public https origin must fail closed.
  assert.equal(
    resolveCheckoutMode({ APP_ORIGIN: "https://shop.example.com" }),
    "disabled",
  );
  assert.equal(
    resolveCheckoutMode({
      NODE_ENV: "development",
      CHECKOUT_MODE: "demo",
      APP_ORIGIN: "https://shop.example.com",
    }),
    "disabled",
  );
  assert.equal(
    resolveCheckoutMode({ NODE_ENV: "production", CHECKOUT_MODE: "demo" }),
    "disabled",
  );
  assert.equal(
    resolveCheckoutMode({ NODE_ENV: "development", CHECKOUT_MODE: "disabled" }),
    "disabled",
  );
  assert.equal(
    resolveCheckoutMode({
      NODE_ENV: "development",
      CHECKOUT_MODE: "demo",
      APP_ORIGIN: "http://localhost:3000",
    }),
    "demo",
  );
});

test("demo checkout status never implies payment or confirmation", () => {
  assert.equal(DEMO_ORDER_STATUS, "demo-unpaid");
  for (const paidStatus of ["confirmed", "paid", "completed"]) {
    assert.equal(isPaidOrConfirmedStatus(paidStatus), true);
  }
  assert.equal(isPaidOrConfirmedStatus(DEMO_ORDER_STATUS), false);
});

test("the public receipt checks existence only and never renders private order details", () => {
  assert.match(receiptPage, /orderExistsByNumber/);
  assert.doesNotMatch(receiptPage, /getOrderByNumber|customerName|deliveryCode|email|totalCents/);
  assert.match(receiptPage, /robots: \{ index: false, follow: false \}/);
});
