/**
 * Known wallet sources and transfer destinations.
 *
 * Pure constants — shared by Zod validation, the API layer and the UI so a
 * single list decides what the system accepts. New corridors are added by
 * seeding a `wallet_transfer_routes` row (and, for a brand-new wallet
 * brand, extending these lists plus the database CHECK constraints in a
 * follow-up migration).
 */

export const WALLET_SOURCES = [
  "vodafone_cash",
  "orange_cash",
  "etisalat_cash",
  "we_pay",
] as const;

export type WalletSource = (typeof WALLET_SOURCES)[number];

/** InstaPay is a destination only — never a "from" wallet in this release. */
export const WALLET_DESTINATIONS = [
  "vodafone_cash",
  "orange_cash",
  "etisalat_cash",
  "we_pay",
  "instapay",
] as const;

export type WalletDestination = (typeof WALLET_DESTINATIONS)[number];

export function isWalletSource(value: unknown): value is WalletSource {
  return typeof value === "string" && (WALLET_SOURCES as readonly string[]).includes(value);
}

export function isWalletDestination(value: unknown): value is WalletDestination {
  return (
    typeof value === "string" && (WALLET_DESTINATIONS as readonly string[]).includes(value)
  );
}
