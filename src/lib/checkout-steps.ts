/**
 * Checkout step progression for the 5-step indicator (steps 5 lives on the
 * confirmation page). Pure and dependency-free so the behavior is unit-tested
 * directly: the bar must reflect the first section that still needs input —
 * it must never skip section 2 while a partial address is being typed, and it
 * must never strand shoppers who legitimately skip the optional address.
 *
 * - submitting → 4 (review/submit, matches the placing-order state)
 * - invalid name/email → 1 (customer information)
 * - address partially filled → 2 (digital delivery & billing address)
 * - otherwise → 3 (payment & promo; the address section is optional, so an
 *   untouched or fully-filled address both mean "move on")
 */
export type CheckoutStepForm = {
  customerName: string;
  email: string;
  addressLine1: string;
  city: string;
  postalCode: string;
  country: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function computeCheckoutStep(
  form: CheckoutStepForm,
  submitting: boolean,
): number {
  if (submitting) return 4;

  const infoComplete =
    form.customerName.trim().length >= 2 && EMAIL_PATTERN.test(form.email.trim());
  if (!infoComplete) return 1;

  const addressFields = [form.addressLine1, form.city, form.postalCode, form.country];
  const touched = addressFields.filter((value) => value.trim().length > 0).length;
  if (touched > 0 && touched < addressFields.length) return 2;

  return 3;
}
