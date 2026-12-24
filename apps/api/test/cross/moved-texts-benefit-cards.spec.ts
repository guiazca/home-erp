import { describe, expect, it } from 'vitest';
import { textOrCode } from '../../src/shared/error-catalog';
import { summarizeValidity, remainingByValidity } from '../../src/modules/finance/benefit-cards/benefit-expiry';
import { matchTopUps } from '../../src/modules/finance/benefit-cards/benefit-top-up-matching';
import { isAutoResolution } from '../../src/modules/finance/contracts/debit-alerts';

/**
 * ADR-0036: these texts moved from benefit-expiry.ts and benefit-top-up-matching.ts to
 * packages/i18n. Each expectation is the original sentence, written by hand, so the
 * wording and the spacing cannot drift without this test failing.
 */
describe('benefit card texts moved to the catalog keep their pt-PT wording', () => {
  it('invalid date, with the value inserted as written', () => {
    const value = '2026-02-30';
    expect(textOrCode('BENEFIT_DATE_INVALID', { value })).toBe(`Data inválida: ${value}`);
  });

  it('negative amount', () => {
    const value = '-5';
    expect(textOrCode('BENEFIT_AMOUNT_NEGATIVE', { value })).toBe(`Valor inválido: ${value} não pode ser negativo`);
  });

  it('alert window and reconciliation window, both must be whole days of zero or more', () => {
    expect(textOrCode('BENEFIT_ALERT_WINDOW_INVALID')).toBe(
      'A janela de alerta tem de ser um número inteiro de dias, igual ou superior a zero.',
    );
    expect(textOrCode('BENEFIT_MATCH_WINDOW_INVALID')).toBe(
      'A janela de conciliação tem de ser um número inteiro de dias, igual ou superior a zero.',
    );
  });

  it('consumption above the available balance', () => {
    expect(textOrCode('BENEFIT_CONSUMPTION_EXCEEDS_BALANCE')).toBe('O consumo excede o saldo disponível.');
  });

  it('a user-typed value is inserted as written, never expanded as a placeholder', () => {
    expect(textOrCode('BENEFIT_DATE_INVALID', { value: '{{value}}' })).toBe('Data inválida: {{value}}');
  });
});

describe('the modules throw the same sentences as before the move', () => {
  it('invalid day in the validity summary', () => {
    expect(() => summarizeValidity([], '2026-02-30', 30)).toThrow(new Error('Data inválida: 2026-02-30'));
  });

  it('negative bucket amount in the validity summary', () => {
    expect(() => summarizeValidity([{ amount: '-5', validUntil: null }], '2026-01-01', 30)).toThrow(
      new Error('Valor inválido: -5,00 não pode ser negativo'),
    );
  });

  it('alert window that is not a whole number of zero or more days', () => {
    expect(() => summarizeValidity([], '2026-01-01', -1)).toThrow(
      new Error('A janela de alerta tem de ser um número inteiro de dias, igual ou superior a zero.'),
    );
  });

  it('consumption above the balance', () => {
    expect(() => remainingByValidity([{ amount: '10', validUntil: null }], '20')).toThrow(
      new Error('O consumo excede o saldo disponível.'),
    );
  });

  it('invalid top-up day in the reconciliation', () => {
    const topUp = { id: 't1', date: '2026-02-30', amount: '1', currency: 'EUR' };
    expect(() => matchTopUps([topUp], [], 3)).toThrow(new Error('Data inválida: 2026-02-30'));
  });

  it('reconciliation window that is not a whole number of zero or more days', () => {
    expect(() => matchTopUps([], [], 1.5)).toThrow(
      new Error('A janela de conciliação tem de ser um número inteiro de dias, igual ou superior a zero.'),
    );
  });
});

describe('stored auto-resolution value is not moved', () => {
  // The stored sentence is compared with what is already in the database: it must keep
  // its exact wording, or reopening the alerts closed before AUTO_RESOLUTION breaks.
  it('still recognises the historical auto-closing sentence', () => {
    expect(isAutoResolution('Fechado automaticamente: a divergência deixou de se aplicar.')).toBe(true);
  });
});
