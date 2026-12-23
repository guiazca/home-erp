import { describe, expect, it } from 'vitest';
import { textOrCode, useLocaleRegistryForTesting } from '../../../shared/error-catalog';
import { RATE_MAX_AGE_DAYS } from '../exchange-rates/rate-policy';

/**
 * ADR-0036: the conversion policy sent with the monthly and annual reports is a
 * catalog text (REPORT_CONVERSION_POLICY). The expectation below is the sentence the
 * code had before the move, written by hand: the wording must not change, only its place.
 */
describe('conversionPolicy text of the reports', () => {
  it('keeps the wording of the code before the move to the catalog', () => {
    useLocaleRegistryForTesting();
    expect(RATE_MAX_AGE_DAYS).toBe(31);
    expect(textOrCode('REPORT_CONVERSION_POLICY', { days: RATE_MAX_AGE_DAYS })).toBe(
      'Taxa direta mais recente não posterior ao movimento e com no máximo 31 dias; sem taxa, o valor fica por converter.',
    );
  });
});
