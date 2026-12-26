import { describe, expect, it } from 'vitest';
import { rateMatchesAmounts } from './exchange-rate-check';

describe('rateMatchesAmounts (FIN-020)', () => {
  it.each([
    ['100.00', '550.00', '5.5', 'BRL'],
    ['10.00', '61.23', '6.123456', 'BRL'],
    ['600.00', '100.00', '0.1667', 'EUR'],
    ['100.00', '110.00', '1.10', 'USD'],
    // One yen of rounding, no decimals in the currency.
    ['10.00', '1623', '162.25', 'JPY'],
  ])('accepts %s sent as %s at %s %s', (sent, received, rate, currency) => {
    expect(rateMatchesAmounts(sent, received, rate, currency)).toBe(true);
  });

  it.each([
    ['100.00', '550.00', '9.99', 'BRL'],
    ['100.00', '550.00', '5.51', 'BRL'],
    ['100.00', '550.02', '5.5', 'BRL'],
    // Too few decimals to be a rounding of 550/100.
    ['100.00', '550.00', '6', 'BRL'],
    // The inverse of the rate.
    ['600.00', '100.00', '6', 'EUR'],
  ])('refuses %s sent as %s at %s %s', (sent, received, rate, currency) => {
    expect(rateMatchesAmounts(sent, received, rate, currency)).toBe(false);
  });
});
