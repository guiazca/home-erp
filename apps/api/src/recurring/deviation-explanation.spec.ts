import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { deviationExplanation } from './recurring.service';

describe('deviationExplanation (alert text shown to the person)', () => {
  it('writes amounts and the percentage with the decimal comma and the currency decimals', () => {
    const expected = new Decimal('12.5');
    const actual = new Decimal('13');
    const delta = actual.minus(expected);
    const percent = delta.dividedBy(expected).times(100);

    expect(deviationExplanation({ expected, actual, delta, percent, currency: 'EUR' })).toBe(
      'Esperado 12,50 EUR, cobrado 13,00 EUR. Diferença de 0,50 EUR (4,0%).',
    );
  });

  it('keeps the sign of a lower charge and groups thousands', () => {
    const expected = new Decimal('1500');
    const actual = new Decimal('1200');
    const delta = actual.minus(expected);
    const percent = delta.dividedBy(expected).times(100);

    expect(deviationExplanation({ expected, actual, delta, percent, currency: 'EUR' })).toBe(
      'Esperado 1 500,00 EUR, cobrado 1 200,00 EUR. Diferença de -300,00 EUR (-20,0%).',
    );
  });

  it('uses the currency decimals, not always two', () => {
    const expected = new Decimal('1000');
    const actual = new Decimal('1100');
    const delta = actual.minus(expected);
    const percent = delta.dividedBy(expected).times(100);

    expect(deviationExplanation({ expected, actual, delta, percent, currency: 'BHD' })).toBe(
      'Esperado 1\u00a0000,000 BHD, cobrado 1\u00a0100,000 BHD. Diferença de 100,000 BHD (10,0%).',
    );
  });
});
