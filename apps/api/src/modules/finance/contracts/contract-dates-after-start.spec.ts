import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { assertDatesAfterStart } from './contracts.service';

// Regression for senior review 01b FIN-77: a lock-in or a promotion ending before the start of the
// contract was accepted and listed as if it had already ended.
describe('assertDatesAfterStart (senior review 01b FIN-77)', () => {
  it('refuses a lock-in that ends before the start', () => {
    let thrown: unknown;
    try {
      assertDatesAfterStart('2026-06-01', '2025-01-01', null);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getResponse()).toEqual({ messageCode: 'CONTRACT_LOCK_IN_BEFORE_START' });
  });

  it('refuses a promotion that ends before the start', () => {
    expect(() => assertDatesAfterStart('2026-06-01', null, '2026-05-31')).toThrow(BadRequestException);
  });

  it('accepts dates on or after the start, and absent dates', () => {
    expect(() => assertDatesAfterStart('2026-06-01', '2026-06-01', '2026-07-01')).not.toThrow();
    expect(() => assertDatesAfterStart('2026-06-01', null, null)).not.toThrow();
    expect(() => assertDatesAfterStart('2026-06-01')).not.toThrow();
  });
});
