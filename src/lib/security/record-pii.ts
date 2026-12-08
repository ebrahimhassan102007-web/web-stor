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
