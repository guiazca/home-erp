import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { assertCurrencyPrecision } from './money-input';

function refusal(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    if (error instanceof BadRequestException) return error.getResponse();
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('assertCurrencyPrecision refuses by catalog code, never by a sentence', () => {
  it('names the currency that allows no decimals', () => {
    expect(refusal(() => assertCurrencyPrecision('10.5', 'JPY', 'amount'))).toEqual({
      messageCode: 'MONEY_NO_DECIMALS_ALLOWED',
      messageParams: { field: 'amount', currency: 'JPY', places: 0 },
    });
  });

  it('gives the maximum decimals for a currency with places', () => {
    expect(refusal(() => assertCurrencyPrecision('1.234', 'EUR', 'amount'))).toEqual({
      messageCode: 'MONEY_MAX_DECIMALS',
      messageParams: { field: 'amount', currency: 'EUR', places: 2 },
    });
  });

  it('accepts an amount within the precision', () => {
    expect(() => assertCurrencyPrecision('1.23', 'EUR', 'amount')).not.toThrow();
  });
});
