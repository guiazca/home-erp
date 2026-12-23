import { describe, expect, it } from 'vitest';
import { textOrCodeIn, DEFAULT_LOCALE } from '../../shared/error-catalog';
import { installmentCycles, parseIso } from '../../shared/dates';
import { splitIntoInstallments, toDecimal } from '../../shared/money';

/**
 * ADR-0036: the developer-invariant texts of shared/dates.ts and shared/money.ts moved to
 * packages/i18n. Each expectation is the original sentence, written by hand, so the
 * wording and the spacing cannot drift without this test failing.
 */
describe('shared texts moved to the catalog keep their pt-PT wording', () => {
  const t = (code: string, params?: Record<string, string | number>) => textOrCodeIn(DEFAULT_LOCALE, code, params);

  it('invalid date', () => {
    expect(t('DATE_INVALID', { value: '2026-1-5' })).toBe('Data inválida: 2026-1-5');
  });

  it('invalid closing month', () => {
    expect(t('MONTH_INVALID', { value: '2026-13' })).toBe('Mês inválido: 2026-13');
  });

  it('invalid monetary value', () => {
    expect(t('MONEY_VALUE_INVALID', { value: 'abc' })).toBe('Valor monetário inválido: abc');
  });

  it('invalid installment count', () => {
    expect(t('INSTALLMENT_COUNT_INVALID', { count: 0 })).toBe('Número de parcelas inválido: 0');
  });

  it('split that would leave an installment at zero, as one sentence', () => {
    expect(t('INSTALLMENT_SPLIT_TOO_SMALL', { total: '0,02', currency: 'EUR', count: 3 })).toBe(
      'Não é possível dividir 0,02 EUR em 3 parcelas: algumas ficariam a zero.',
    );
  });

  it('a value typed by the person is inserted as written, never expanded as a placeholder', () => {
    expect(t('DATE_INVALID', { value: '{{value}}' })).toBe('Data inválida: {{value}}');
  });
});

describe('the modules throw the same sentences as before the move', () => {
  it('parseIso with a malformed day', () => {
    expect(() => parseIso('2026-1-5')).toThrow(new Error('Data inválida: 2026-1-5'));
  });

  it('installmentCycles with a malformed closing month', () => {
    expect(() => installmentCycles(parseIso('2026-01-10'), 3, 5, 10, '2026-13')).toThrow(new Error('Mês inválido: 2026-13'));
  });

  it('toDecimal with a value that is not finite', () => {
    expect(() => toDecimal(Infinity)).toThrow(new Error('Valor monetário inválido: Infinity'));
  });

  it('splitIntoInstallments with zero installments', () => {
    expect(() => splitIntoInstallments('1000', 0, 'EUR')).toThrow(new Error('Número de parcelas inválido: 0'));
  });

  it('splitIntoInstallments when a part would be zero', () => {
    expect(() => splitIntoInstallments('0.02', 3, 'EUR')).toThrow(
      new Error('Não é possível dividir 0,02 EUR em 3 parcelas: algumas ficariam a zero.'),
    );
  });
});
