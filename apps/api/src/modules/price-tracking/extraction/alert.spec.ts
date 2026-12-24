import { describe, expect, it } from 'vitest';
import { decideTargetAlert } from './alert';

const base = {
  targetPrice: '50.00',
  targetCurrency: 'EUR',
  previousPrice: '60.00',
  previousCurrency: 'EUR',
  currentPrice: '49.90',
  currentCurrency: 'EUR',
};

describe('decideTargetAlert', () => {
  it('alerts when the price first reaches the target', () => {
    expect(decideTargetAlert(base)).toEqual({ alert: true, reason: 'TARGET_REACHED' });
  });

  it('alerts on the first observation when there is no previous price', () => {
    expect(decideTargetAlert({ ...base, previousPrice: null, previousCurrency: null })).toEqual({ alert: true, reason: 'TARGET_REACHED' });
  });

  it('does not alert again while the price stays at or below the target', () => {
    expect(decideTargetAlert({ ...base, previousPrice: '50.00', currentPrice: '45.00' })).toEqual({ alert: false, why: 'already-below' });
  });

  it('does not alert when there is no target', () => {
    expect(decideTargetAlert({ ...base, targetPrice: null, targetCurrency: null })).toEqual({ alert: false, why: 'no-target' });
  });

  it('does not alert above the target', () => {
    expect(decideTargetAlert({ ...base, currentPrice: '50.01' })).toEqual({ alert: false, why: 'above-target' });
  });

  it('never compares different currencies, because there is no exchange rate here', () => {
    expect(decideTargetAlert({ ...base, currentPrice: '10.00', currentCurrency: 'USD' })).toEqual({
      alert: false,
      why: 'currency-mismatch',
    });
  });

  it('treats a previous price in another currency as no previous price', () => {
    expect(decideTargetAlert({ ...base, previousPrice: '40.00', previousCurrency: 'USD' })).toEqual({
      alert: true,
      reason: 'TARGET_REACHED',
    });
  });

  it('compares exactly, with no floating point rounding', () => {
    expect(decideTargetAlert({ ...base, targetPrice: '0.30', previousPrice: '0.40', currentPrice: '0.30' })).toEqual({
      alert: true,
      reason: 'TARGET_REACHED',
    });
  });
});
