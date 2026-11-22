import { Decimal } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { levelOf } from './budgets.service';

const d = (v: string) => new Decimal(v);

describe('budget thresholds (exact, no rounding)', () => {
  it.each([
    ['0', 'OK'],
    ['79.99', 'OK'],
    ['80.00', 'NEAR'],
    ['99.99', 'NEAR'],
    ['100.00', 'OVER'],
    ['100.01', 'OVER'],
    ['-20.00', 'OK'], // estornos acima do gasto
  ])('spent %s of 100.00 is %s', (spent, level) => {
    expect(levelOf(d(spent), d('100.00'))).toBe(level);
  });

  it('is exact with fractions that floats get wrong', () => {
    // 0.1 + 0.2 = 0.30000000000000004 em float; aqui é exatamente 0.30 = 100% de 0.30.
    expect(levelOf(d('0.1').plus('0.2'), d('0.30'))).toBe('OVER');
    expect(levelOf(d('0.24'), d('0.30'))).toBe('NEAR');
  });

  it('a zero limit never alerts (no division by zero)', () => {
    expect(levelOf(d('50'), d('0'))).toBe('OK');
  });
});
