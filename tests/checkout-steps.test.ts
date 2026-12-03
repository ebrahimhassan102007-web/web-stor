import { test } from "node:test";
import assert from "node:assert/strict";
import { computeCheckoutStep, type CheckoutStepForm } from "../src/lib/checkout-steps";

const empty: CheckoutStepForm = {
  customerName: "",
  email: "",
  addressLine1: "",
  city: "",
  postalCode: "",
  country: "",
};

const infoValid = { customerName: "أحمد محمد", email: "buyer@example.com" };

test("checkout step: incomplete customer info stays on step 1", () => {
  assert.equal(computeCheckoutStep({ ...empty, ...infoValid, email: "" }, false), 1);
  assert.equal(computeCheckoutStep({ ...empty, customerName: "A", email: "buyer@example.com" }, false), 1);
  assert.equal(
    computeCheckoutStep({ ...empty, ...infoValid, email: "not-an-email" }, false),
    1,
  );
  assert.equal(computeCheckoutStep(empty, false), 1);
});

test("checkout step: valid info with untouched optional address lands on step 3 (payment)", () => {
  assert.equal(computeCheckoutStep({ ...empty, ...infoValid }, false), 3);
});

test("checkout step: a partially filled address highlights step 2 — never skips it", () => {
  assert.equal(
    computeCheckoutStep({ ...empty, ...infoValid, addressLine1: "12 Main St" }, false),
    2,
  );
  assert.equal(
    computeCheckoutStep(
      { ...empty, ...infoValid, addressLine1: "12 Main St", city: "Cairo", country: "EG" },
      false,
    ),
    2,
  );
});

test("checkout step: fully filled address moves on to step 3", () => {
  assert.equal(
    computeCheckoutStep(
      {
        ...empty,
        ...infoValid,
        addressLine1: "12 Main St",
        city: "Cairo",
        postalCode: "11511",
        country: "EG",
      },
      false,
    ),
    3,
  );
});

test("checkout step: submitting pins step 4 regardless of field state", () => {
  assert.equal(computeCheckoutStep({ ...empty, ...infoValid }, true), 4);
  assert.equal(computeCheckoutStep(empty, true), 4);
});

test("checkout step: whitespace-only values count as untouched", () => {
  assert.equal(
    computeCheckoutStep({ ...empty, ...infoValid, addressLine1: "   ", city: " " }, false),
    3,
  );
  assert.equal(
    computeCheckoutStep({ ...empty, customerName: "  x  ", email: "buyer@example.com" }, false),
    1,
  );
});
