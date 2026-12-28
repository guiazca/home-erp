import { Decimal } from 'decimal.js';

export type AlertDecision =
  { alert: true; reason: 'TARGET_REACHED' } | { alert: false; why: 'no-target' | 'currency-mismatch' | 'above-target' | 'already-below' };

export type TargetAlertInput = {
  targetPrice: string | null;
  targetCurrency: string | null;
  previousPrice: string | null;
  previousCurrency: string | null;
  currentPrice: string;
  currentCurrency: string;
};

/**
 * Decides whether a new observation should raise a target-price alert. It alerts when
 * the price first reaches the target, not on every check below it. Different currencies
 * are never compared: there is no exchange rate in this step.
 */
export function decideTargetAlert(input: TargetAlertInput): AlertDecision {
  if (input.targetPrice === null || input.targetCurrency === null) return { alert: false, why: 'no-target' };
  if (input.targetCurrency !== input.currentCurrency) return { alert: false, why: 'currency-mismatch' };

  const target = new Decimal(input.targetPrice);
  const current = new Decimal(input.currentPrice);
  if (current.gt(target)) return { alert: false, why: 'above-target' };

  const previousInSameCurrency =
    input.previousPrice !== null && input.previousCurrency === input.currentCurrency ? new Decimal(input.previousPrice) : null;
  if (previousInSameCurrency !== null && previousInSameCurrency.lte(target)) return { alert: false, why: 'already-below' };

  return { alert: true, reason: 'TARGET_REACHED' };
}

export type PriceDropAlertDecision =
  { alert: true; reason: 'PRICE_DROP' } | { alert: false; why: 'no-previous' | 'currency-mismatch' | 'not-lower' };

export type PriceDropAlertInput = {
  previousPrice: string | null;
  previousCurrency: string | null;
  currentPrice: string;
  currentCurrency: string;
};

/**
 * Decides whether a new observation is lower than the previous one, in the same currency.
 * Each decrease alerts, unlike the target alert, which fires once per crossing.
 */
export function decidePriceDrop(input: PriceDropAlertInput): PriceDropAlertDecision {
  if (input.previousPrice === null || input.previousCurrency === null) return { alert: false, why: 'no-previous' };
  if (input.previousCurrency !== input.currentCurrency) return { alert: false, why: 'currency-mismatch' };

  const previous = new Decimal(input.previousPrice);
  const current = new Decimal(input.currentPrice);
  if (!current.lt(previous)) return { alert: false, why: 'not-lower' };

  return { alert: true, reason: 'PRICE_DROP' };
}
