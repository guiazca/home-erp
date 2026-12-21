import { describe, expect, it } from 'vitest';
import { textOrCode } from './error-catalog';

/**
 * ADR-0036: these texts moved from recurring.service.ts and transfer-pairing.service.ts
 * to packages/i18n. Each expectation rebuilds the template the code used before, by
 * hand, so the wording and the spacing cannot drift without this test failing.
 */
describe('recurring and transfer texts moved to the catalog keep their pt-PT wording', () => {
  it('dismissed charge: alert and audit reason', () => {
    const why = 'Pago em numerário';
    expect(textOrCode('RECURRING_ALERT_CHARGE_DISMISSED', { reason: why })).toBe(`Cobrança descartada: ${why}`);
    expect(textOrCode('RECURRING_AUDIT_DISMISS_REASON', { reason: why, dueDate: '2026-12-05', ruleId: 'rule-1' })).toBe(
      `${why} (vencimento 2026-12-05, recorrência rule-1)`,
    );
  });

  it('bill already registered closes the missing-charge alert', () => {
    expect(textOrCode('RECURRING_ALERT_BILL_REGISTERED')).toBe(
      'A fatura do contrato para este período está registada.',
    );
  });

  it('missing expected charge: discrepancy and review item', () => {
    const name = 'Água';
    const dueDate = '2026-12-05';
    const toleranceDays = 3;
    expect(textOrCode('RECURRING_DISCREPANCY_MISSING_TITLE', { name })).toBe(`${name} — cobrança esperada não apareceu`);
    expect(textOrCode('RECURRING_DISCREPANCY_MISSING_EXPLANATION', { name, dueDate, toleranceDays })).toBe(
      `Era esperada uma cobrança de ${name} a ${dueDate}. ` +
        `Passaram ${toleranceDays} dias de tolerância e não foi encontrada ` +
        'nenhuma transação correspondente.',
    );
    expect(textOrCode('RECURRING_REVIEW_MISSING_TITLE', { name })).toBe(`${name} não chegou`);
    expect(textOrCode('RECURRING_REVIEW_MISSING_DESCRIPTION', { dueDate })).toBe(`Esperada a ${dueDate}.`);
  });

  it('amount variance explanation', () => {
    const expected = '100.00';
    const actual = '120.50';
    const currency = 'EUR';
    const delta = '20.50';
    const percent = (20.5).toFixed(1);
    expect(
      textOrCode('RECURRING_DISCREPANCY_VARIANCE_EXPLANATION', { expected, actual, currency, delta, percent }),
    ).toBe(
      `Esperado ${expected} ${currency}, ` +
        `cobrado ${actual} ${currency}. ` +
        `Diferença de ${delta} (${percent}%).`,
    );
  });

  it('amount variance title, in both directions', () => {
    const name = 'Água';
    expect(textOrCode('RECURRING_DISCREPANCY_VARIANCE_TITLE_ABOVE', { name })).toBe(`${name} — valor acima do esperado`);
    expect(textOrCode('RECURRING_DISCREPANCY_VARIANCE_TITLE_BELOW', { name })).toBe(`${name} — valor abaixo do esperado`);
  });

  it('transfer pairing: partial analysis note and cross-currency note', () => {
    const limit = 500;
    expect(textOrCode('TRANSFER_ANALYSIS_PARTIAL_NOTE', { limit })).toBe(
      `Análise parcial: há mais de ${limit} movimentos neste período ou nas datas à volta dele, e nem todos foram analisados. Podem faltar pares, e a ambiguidade pode não estar completa.`,
    );
    expect(textOrCode('TRANSFER_CROSS_CURRENCY_NOTE')).toBe(
      'Pares entre moedas diferentes só são propostos quando existe uma taxa de relatório registada (ecrã Câmbio); a taxa efetiva fica a implícita no par.',
    );
  });

  it('transfer pairing: stored reason and transaction description', () => {
    const debitId = 'debit-1';
    const creditId = 'credit-2';
    const description = 'Para poupança';
    expect(textOrCode('TRANSFER_PAIR_REASON', { debitId, creditId })).toBe(
      `Emparelhadas como transferência (${debitId} / ${creditId})`,
    );
    expect(textOrCode('TRANSFER_DESCRIPTION', { description })).toBe(`Transferência: ${description}`);
  });

  it('a user-typed value is inserted as written, never expanded as a placeholder', () => {
    expect(textOrCode('RECURRING_ALERT_CHARGE_DISMISSED', { reason: '{{dueDate}}' })).toBe(
      'Cobrança descartada: {{dueDate}}',
    );
  });
});
