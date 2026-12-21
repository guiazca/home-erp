import { describe, expect, it } from 'vitest';
import { AUTO_RESOLUTION } from './debit-alerts';
import { auditThreeLevels, expectedPrice, type ContractTerms } from './three-level-audit';

/**
 * Pins the Portuguese text the audit produces. The texts come from the catalog
 * (ADR-0036), so this checks the rendered sentences, values included.
 */

const fixed: ContractTerms = {
  priceType: 'FIXED',
  currency: 'EUR',
  contractedAmount: '50.00',
  discountAmount: '5.00',
  discountEndsOn: '2026-06-30',
  toleranceAmount: '0',
  startDate: '2026-01-01',
  endDate: null,
};

const audit = (over: Partial<Parameters<typeof auditThreeLevels>[0]>) =>
  auditThreeLevels({
    terms: fixed,
    referenceDate: '2026-03-01',
    billTotal: null,
    debits: [],
    dueDate: null,
    today: '2026-06-01',
    currency: 'EUR',
    ...over,
  });

describe('contract audit texts', () => {
  it('explains why there is no expected price', () => {
    expect(expectedPrice({ ...fixed, priceType: 'VARIABLE' }, '2026-03-01').note).toBe(
      'Contrato de valor variável: não há um valor contratado fixo para comparar.',
    );
    expect(expectedPrice({ ...fixed, contractedAmount: null }, '2026-03-01').note).toBe(
      'O contrato não tem valor contratado registado.',
    );
    expect(expectedPrice(fixed, '2025-12-31').note).toBe(
      'A data 2025-12-31 está fora da vigência do contrato: não há valor contratado para comparar.',
    );
    expect(audit({ terms: null, billTotal: '50.00' }).notes).toEqual(['Sem contrato associado.']);
  });

  it('says when a discount has ended', () => {
    expect(audit({ referenceDate: '2026-07-01', billTotal: '50.00' }).notes).toEqual([
      'O desconto de 5.00 EUR terminou a 2026-06-30: o valor esperado passou a 50.00 EUR.',
    ]);
  });

  it('names a lost discount and its end date in the explanation', () => {
    const [finding] = audit({ billTotal: '50.00' }).findings;
    expect(finding).toMatchObject({
      type: 'DISCOUNT_DISAPPEARED',
      title: 'Desconto contratado não aplicado',
      explanation:
        'Contratado 45.00 EUR, faturado 50.00 EUR: diferença de 5.00 EUR. ' +
        'A diferença é igual ao desconto de 5.00 EUR, que ainda devia aplicar-se (válido até 2026-06-30).',
    });
  });

  it('names a billed value above or below the contract', () => {
    const [below] = audit({ terms: { ...fixed, discountAmount: null }, billTotal: '40.00' }).findings;
    expect(below).toMatchObject({
      type: 'CONTRACT_MISMATCH',
      title: 'Valor faturado abaixo do contratado',
      explanation: 'Contratado 50.00 EUR, faturado 40.00 EUR: diferença de -10.00 EUR.',
    });
  });

  it('names a debit above the bill, and a paid-in-part bill once overdue', () => {
    const [above] = audit({ terms: null, billTotal: '50.00', debits: ['60.00'] }).findings;
    expect(above).toMatchObject({
      type: 'PAYMENT_MISMATCH',
      title: 'Débito acima da fatura',
      explanation: 'Faturado 50.00 EUR, debitado 60.00 EUR: diferença de 10.00 EUR.',
    });
    const [partly] = audit({ terms: null, billTotal: '50.00', debits: ['20.00'], dueDate: '2026-01-01' }).findings;
    expect(partly).toMatchObject({
      title: 'Fatura vencida paga só em parte',
      explanation: 'Faturado 50.00 EUR, debitado 20.00 EUR: diferença de -30.00 EUR.',
    });
  });

  it('says how much is still missing before the due date', () => {
    const result = audit({ terms: { ...fixed, discountAmount: null }, billTotal: '50.00', debits: ['20.00'], dueDate: '2026-12-31' });
    expect(result.status).toBe('PARTIALLY_PAID');
    expect(result.notes).toEqual(['Faltam 30.00 EUR para o total da fatura; o prazo ainda não terminou.']);
  });

  it('keeps the closing text of automatically resolved alerts', () => {
    expect(AUTO_RESOLUTION).toBe('Fechado automaticamente: a divergência deixou de se aplicar.');
  });
});
