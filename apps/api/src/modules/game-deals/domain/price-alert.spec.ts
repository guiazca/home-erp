import { describe, expect, it } from 'vitest';

import { alertDedupKey, discountPercent, evaluatePriceAlert, historicalLow } from './price-alert';

describe('discountPercent', () => {
  it('returns the integer percentage below the original price', () => {
    expect(discountPercent(5999n, 2999n)).toBe(50);
    expect(discountPercent(1000n, 750n)).toBe(25);
  });

  it('returns 0 when there is no discount or the price went up', () => {
    expect(discountPercent(1000n, 1000n)).toBe(0);
    expect(discountPercent(1000n, 1200n)).toBe(0);
  });

  it('returns 100 for a free offer', () => {
    expect(discountPercent(1999n, 0n)).toBe(100);
  });

  it('returns 0 when the original price is zero or negative', () => {
    expect(discountPercent(0n, 0n)).toBe(0);
  });
});

describe('historicalLow', () => {
  it('returns null for an empty history', () => {
    expect(historicalLow([])).toBeNull();
  });

  it('returns the lowest price and the date it was seen', () => {
    const low = historicalLow([
      { priceCents: 3000n, observedAt: new Date('2026-01-01T00:00:00Z') },
      { priceCents: 1500n, observedAt: new Date('2026-02-01T00:00:00Z') },
      { priceCents: 2000n, observedAt: new Date('2026-03-01T00:00:00Z') },
    ]);

    expect(low).toEqual({ priceCents: 1500n, observedAt: new Date('2026-02-01T00:00:00Z') });
  });
});

describe('alertDedupKey', () => {
  it('is stable for the same supplier, product and price', () => {
    expect(alertDedupKey('steam', '730', 1999n)).toBe(alertDedupKey('steam', '730', 1999n));
  });

  it('changes when the price changes, so a new price can alert again', () => {
    expect(alertDedupKey('steam', '730', 1999n)).not.toBe(alertDedupKey('steam', '730', 999n));
  });

  it('separates suppliers with the same product id', () => {
    expect(alertDedupKey('steam', '730', 1999n)).not.toBe(alertDedupKey('gog', '730', 1999n));
  });
});

describe('evaluatePriceAlert', () => {
  const base = {
    key: alertDedupKey('steam', '730', 1500n),
    currentCents: 1500n,
    previousCents: 2000n as bigint | null,
    targetCents: null as bigint | null,
    historicalLowCents: null as bigint | null,
    alreadyAlertedKeys: new Set<string>(),
  };

  it('alerts a price drop when the price falls below the previous one', () => {
    expect(evaluatePriceAlert(base)).toEqual({ status: 'alert', reason: 'price-drop', key: base.key });
  });

  it('alerts when the price reaches the target, even if it did not fall', () => {
    const result = evaluatePriceAlert({ ...base, previousCents: 1500n, targetCents: 1500n });

    expect(result).toEqual({ status: 'alert', reason: 'target-reached', key: base.key });
  });

  it('prefers the target reason over a simple price drop', () => {
    expect(evaluatePriceAlert({ ...base, targetCents: 1600n })).toEqual({
      status: 'alert',
      reason: 'target-reached',
      key: base.key,
    });
  });

  it('alerts a new historical low when the price is below every earlier price', () => {
    const result = evaluatePriceAlert({ ...base, previousCents: 1500n, historicalLowCents: 1600n });

    expect(result).toEqual({ status: 'alert', reason: 'new-historical-low', key: base.key });
  });

  it('skips when the same key was already alerted (duplicate notification)', () => {
    const result = evaluatePriceAlert({ ...base, alreadyAlertedKeys: new Set([base.key]) });

    expect(result).toEqual({ status: 'skip', reason: 'duplicate', key: base.key });
  });

  it('skips when the price did not change and no target is reached', () => {
    const result = evaluatePriceAlert({ ...base, previousCents: 1500n, targetCents: 1000n });

    expect(result).toEqual({ status: 'skip', reason: 'no-change', key: base.key });
  });

  it('skips the first observation when there is nothing to compare with', () => {
    const result = evaluatePriceAlert({ ...base, previousCents: null });

    expect(result).toEqual({ status: 'skip', reason: 'no-change', key: base.key });
  });
});
