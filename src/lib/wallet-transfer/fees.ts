/**
 * Server-owned transfer fee arithmetic — pure, integer-only.
 *
 * The client never supplies a fee, a total, or a price: it asks for a quote
 * (this function, over the stored route row) and the creation path recomputes
 * it inside the transaction from the route as it exists *at insert time*.
 * Rounding is half-up on the percent component so a 1% fee on 1000.00 EGP is
 * exactly 10.00 EGP.
 */

export interface FeeConfig {
  feePercentBps: number;
  feeFixedMinor: number;
}

export interface FeeQuote {
  feeMinor: number;
  totalMinor: number;
}

export function computeTransferFee(amountMinor: number, config: FeeConfig): FeeQuote {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("amountMinor must be a positive safe integer");
  }
  if (
    !Number.isSafeInteger(config.feePercentBps) ||
    config.feePercentBps < 0 ||
    config.feePercentBps > 10_000 ||
    !Number.isSafeInteger(config.feeFixedMinor) ||
    config.feeFixedMinor < 0
  ) {
    throw new Error("Invalid fee configuration");
  }
  const percentPart = Math.floor(
    (amountMinor * config.feePercentBps + 5_000) / 10_000,
  );
  const feeMinor = percentPart + config.feeFixedMinor;
  const totalMinor = amountMinor + feeMinor;
  if (!Number.isSafeInteger(totalMinor) || totalMinor > 2_147_483_647) {
    throw new Error("Transfer total exceeds the stored money range");
  }
  return { feeMinor, totalMinor };
}

/** True when `amountMinor` sits inside the route's configured bounds. */
export function isAmountWithinRouteBounds(
  amountMinor: number,
  bounds: { minAmountMinor: number; maxAmountMinor: number },
): boolean {
  return (
    Number.isSafeInteger(amountMinor) &&
    amountMinor >= bounds.minAmountMinor &&
    amountMinor <= bounds.maxAmountMinor
  );
}
