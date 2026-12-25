/**
 * Domain rules for price alerts.
 *
 * Pure functions only: no I/O, no Prisma types, no network. Money is kept as
 * integer cents (bigint), never as float or number. Percentages are whole
 * numbers computed with bigint arithmetic.
 */

export interface PricePoint {
  priceCents: bigint;
  observedAt: Date;
}

export type PriceAlertReason = 'target-reached' | 'new-historical-low' | 'price-drop';

export type PriceAlertSkipReason = 'duplicate' | 'no-change';

export interface PriceAlertInput {
  /** Dedup key for this supplier, product and price (see alertDedupKey). */
  key: string;
  currentCents: bigint;
  previousCents: bigint | null;
  targetCents: bigint | null;
  /** Lowest price seen before the current observation, or null if none. */
  historicalLowCents: bigint | null;
  alreadyAlertedKeys: ReadonlySet<string>;
}

export type PriceAlertDecision =
  { status: 'alert'; reason: PriceAlertReason; key: string } | { status: 'skip'; reason: PriceAlertSkipReason; key: string };

/**
 * Whole-number discount in percent, rounded down. Returns 0 when there is no
 * discount, when the price went up, or when the original price is not positive.
 */
export function discountPercent(originalCents: bigint, currentCents: bigint): number {
  if (originalCents <= 0n || currentCents >= originalCents) {
    return 0;
  }

  return Number(((originalCents - currentCents) * 100n) / originalCents);
}

/** Lowest point of a price history, or null when the history is empty. */
export function historicalLow(history: readonly PricePoint[]): PricePoint | null {
  let lowest: PricePoint | null = null;

  for (const point of history) {
    if (lowest === null || point.priceCents < lowest.priceCents) {
      lowest = point;
    }
  }

  return lowest;
}

/** Stable key so the same price for the same product is notified only once. */
export function alertDedupKey(supplier: string, supplierId: string, priceCents: bigint): string {
  return `${supplier}:${supplierId}:${priceCents.toString()}`;
}

/**
 * Decides whether a new price observation should notify the owner.
 * Order: duplicate check, then target reached, then new historical low, then a drop.
 */
export function evaluatePriceAlert(input: PriceAlertInput): PriceAlertDecision {
  if (input.alreadyAlertedKeys.has(input.key)) {
    return { status: 'skip', reason: 'duplicate', key: input.key };
  }

  if (input.targetCents !== null && input.currentCents <= input.targetCents) {
    return { status: 'alert', reason: 'target-reached', key: input.key };
  }

  if (input.historicalLowCents !== null && input.currentCents < input.historicalLowCents) {
    return { status: 'alert', reason: 'new-historical-low', key: input.key };
  }

  if (input.previousCents !== null && input.currentCents < input.previousCents) {
    return { status: 'alert', reason: 'price-drop', key: input.key };
  }

  return { status: 'skip', reason: 'no-change', key: input.key };
}
