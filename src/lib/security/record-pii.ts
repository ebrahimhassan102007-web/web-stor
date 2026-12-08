/**
 * Record-level sealing for non-user tables (S-27).
 *
 * Orders carry the buyer's name, email and delivery address. Seller profiles
 * carry a phone number. Disputes carry the buyer's free-text account of the
 * problem. Each of these is sealed as one authenticated envelope bound to its
 * row id. The legacy plaintext columns are written empty, and the database
 * CHECK constraints (`orders_shipping_sealed`, `seller_profiles_contact_sealed`,
 * `order_disputes_details_sealed`) enforce that.
 *
 * Reads go through the `open*` helpers, which fall back to the legacy column
 * for rows written before S-27.
 *
 * This module has no `server-only` marker so the test suite can exercise it.
 * It must never be imported by client code.
 */
import {
  currentFieldKeyring,
  fieldContext,
  openField,
  openJsonField,
  sealField,
  sealJsonField,
  type FieldKeyring,
} from "@/lib/security/field-crypto";

export type ShippingBundle = {
  customerName: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postalCode: string;
  country: string;
};

const SHIPPING_KEYS = ["customerName", "email", "addressLine1", "addressLine2", "city", "postalCode", "country"] as const;

function isShippingBundle(value: unknown): value is ShippingBundle {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return SHIPPING_KEYS.every((key) => typeof record[key] === "string");
}

/** Column values for an order row whose buyer data is stored sealed. */
export function sealOrderShipping(orderId: string, bundle: ShippingBundle, keyring: FieldKeyring = currentFieldKeyring()) {
  return {
    shippingCiphertext: sealJsonField(
      { ...bundle, email: bundle.email.trim().toLowerCase() },
      fieldContext("orders", "shipping", orderId),
      keyring,
    ),
    customerName: "",
    email: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    postalCode: "",
    country: "",
  } as const;
}

/** Buyer data for an authorised server-side use (order owner, support, owner ops). */
export function openOrderShipping(
  row: ShippingBundle & { id: string; shippingCiphertext: string | null },
  keyring: FieldKeyring = currentFieldKeyring(),
): ShippingBundle {
  if (row.shippingCiphertext) {
    return openJsonField(row.shippingCiphertext, fieldContext("orders", "shipping", row.id), isShippingBundle, keyring);
  }
  return {
    customerName: row.customerName,
    email: row.email,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    postalCode: row.postalCode,
    country: row.country,
  };
}

export type SellerContact = { phone: string; businessRegistration: string };

/**
 * Column values for a seller profile whose contact fields are stored sealed.
 * Both fields move together because `seller_profiles_contact_sealed` requires
 * each plaintext column to be empty once the bundle is set.
 */
export function sealSellerContact(sellerId: string, contact: SellerContact, keyring: FieldKeyring = currentFieldKeyring()) {
  const phone = contact.phone.trim();
  const businessRegistration = contact.businessRegistration.trim();
  return {
    phone: "",
    businessRegistration: "",
    contactCiphertext:
      phone || businessRegistration
        ? sealJsonField({ phone, businessRegistration }, fieldContext("seller_profiles", "contact", sellerId), keyring)
        : null,
  } as const;
}

/** Seller contact fields for an authorised server-side use. */
export function openSellerContact(
  row: { id: string; phone: string; businessRegistration: string; contactCiphertext: string | null },
  keyring: FieldKeyring = currentFieldKeyring(),
): SellerContact {
  if (!row.contactCiphertext) return { phone: row.phone, businessRegistration: row.businessRegistration };
  return openJsonField(row.contactCiphertext, fieldContext("seller_profiles", "contact", row.id), isSellerContact, keyring);
}

function isSellerContact(value: unknown): value is SellerContact {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.phone === "string" && typeof record.businessRegistration === "string";
}

/** Column values for a dispute whose buyer narrative is stored sealed. */
export function sealDisputeDetails(disputeId: string, details: string, keyring: FieldKeyring = currentFieldKeyring()) {
  return {
    details: "",
    detailsCiphertext: details
      ? sealField(details, fieldContext("order_disputes", "details", disputeId), keyring)
      : null,
  } as const;
}

/** Buyer narrative for an authorised server-side use. */
export function openDisputeDetails(
  row: { id: string; details: string; detailsCiphertext: string | null },
  keyring: FieldKeyring = currentFieldKeyring(),
): string {
  return row.detailsCiphertext
    ? openField(row.detailsCiphertext, fieldContext("order_disputes", "details", row.id), keyring)
    : row.details;
}

/* ------------------------------------------------------------------ */
/* Fulfilment target and session user-agent (S-27, migration 0013)     */
/* ------------------------------------------------------------------ */

export type FulfillmentTarget = { type: string; value: string };

/**
 * AAD row id for tables whose serial primary key is assigned by the database
 * after the sealed value is computed, and which are upserted. The parent id and
 * product id are stable and unique together, so a value cannot be moved to
 * another line, and an upsert keeps the same binding. The `-` separator is
 * unambiguous because the parent id is a fixed-length UUID.
 */
export function lineRowId(parentId: string, productId: number): string {
  return `${parentId}-${productId}`;
}

/** Column values for a cart line whose delivery input is stored sealed. */
export function sealCartInput(
  cartId: string,
  productId: number,
  value: string | null,
  keyring: FieldKeyring = currentFieldKeyring(),
) {
  return {
    inputValue: null,
    inputValueCiphertext: value
      ? sealField(value, fieldContext("cart_items", "input_value", lineRowId(cartId, productId)), keyring)
      : null,
  } as const;
}

/** Delivery input for an authorised server-side use (the cart owner's own cart). */
export function openCartInput(
  row: { cartId: string; productId: number; inputValue: string | null; inputValueCiphertext: string | null },
  keyring: FieldKeyring = currentFieldKeyring(),
): string | null {
  if (row.inputValueCiphertext) {
    return openField(
      row.inputValueCiphertext,
      fieldContext("cart_items", "input_value", lineRowId(row.cartId, row.productId)),
      keyring,
    );
  }
  return row.inputValue;
}

function isFulfillmentTarget(value: unknown): value is FulfillmentTarget {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.type === "string" && typeof record.value === "string";
}

/** Column values for an order item whose fulfilment copies are stored sealed. */
export function sealOrderItemFulfilment(
  orderId: string,
  productId: number,
  fulfilment: { deliveryInfo: string | null; fulfillmentTarget: FulfillmentTarget | null },
  keyring: FieldKeyring = currentFieldKeyring(),
) {
  const rowId = lineRowId(orderId, productId);
  return {
    deliveryInfo: null,
    deliveryInfoCiphertext: fulfilment.deliveryInfo
      ? sealField(fulfilment.deliveryInfo, fieldContext("order_items", "delivery_info", rowId), keyring)
      : null,
    fulfillmentTarget: null,
    fulfillmentTargetCiphertext: fulfilment.fulfillmentTarget
      ? sealJsonField(fulfilment.fulfillmentTarget, fieldContext("order_items", "fulfillment_target", rowId), keyring)
      : null,
  } as const;
}

/** Fulfilment copies for an authorised server-side use (the order owner). */
export function openOrderItemFulfilment(
  row: {
    orderId: string;
    productId: number;
    deliveryInfo: string | null;
    deliveryInfoCiphertext: string | null;
    fulfillmentTarget: FulfillmentTarget | null;
    fulfillmentTargetCiphertext: string | null;
  },
  keyring: FieldKeyring = currentFieldKeyring(),
): { deliveryInfo: string | null; fulfillmentTarget: FulfillmentTarget | null } {
  const rowId = lineRowId(row.orderId, row.productId);
  const deliveryInfo = row.deliveryInfoCiphertext
    ? openField(row.deliveryInfoCiphertext, fieldContext("order_items", "delivery_info", rowId), keyring)
    : row.deliveryInfo;
  const fulfillmentTarget = row.fulfillmentTargetCiphertext
    ? openJsonField(
        row.fulfillmentTargetCiphertext,
        fieldContext("order_items", "fulfillment_target", rowId),
        isFulfillmentTarget,
        keyring,
      )
    : row.fulfillmentTarget;
  return { deliveryInfo, fulfillmentTarget };
}

/**
 * Column values for an account session whose user-agent is stored sealed. The
 * session id is generated before the insert because it is bound into the AAD.
 */
export function sealSessionUserAgent(sessionId: string, userAgent: string, keyring: FieldKeyring = currentFieldKeyring()) {
  const trimmed = userAgent.slice(0, 256);
  return {
    userAgent: "",
    userAgentCiphertext: trimmed
      ? sealField(trimmed, fieldContext("account_sessions", "user_agent", sessionId), keyring)
      : null,
  } as const;
}

/** User-agent for the session list shown to its owner. */
export function openSessionUserAgent(
  row: { id: string; userAgent: string; userAgentCiphertext: string | null },
  keyring: FieldKeyring = currentFieldKeyring(),
): string {
  return row.userAgentCiphertext
    ? openField(row.userAgentCiphertext, fieldContext("account_sessions", "user_agent", row.id), keyring)
    : row.userAgent;
}
