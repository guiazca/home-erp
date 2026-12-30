import { describe, expect, it } from 'vitest';
import { auditThreeLevels, expectedPrice, type ContractTerms } from './three-level-audit';

const terms = (extra: Partial<ContractTerms> = {}): ContractTerms => ({
  priceType: 'FIXED',
  currency: 'EUR',
  contractedAmount: '39.90',
  discountAmount: null,
  discountEndsOn: null,
  toleranceAmount: '0',
  startDate: '2026-01-01',
  endDate: null,
  ...extra,
});
const audit = (input: Partial<Parameters<typeof auditThreeLevels>[0]> = {}) =>
  auditThreeLevels({
    terms: terms(),
    referenceDate: '2026-10-31',
    billTotal: null,
    debits: [],
    dueDate: null,
    today: '2026-11-26',
    currency: 'EUR',
    ...input,
  });

describe('three-level audit', () => {
  it('contracted 39.90, debited 49.90: identifies and explains a difference of 10.00', () => {
    const r = audit({ debits: ['49.90'] });
    expect(r).toMatchObject({ contracted: '39.900000', billed: null, debited: '49.900000', status: 'DIVERGENT' });
    expect(r.findings).toEqual([expect.objectContaining({ type: 'CONTRACT_MISMATCH', delta: '10.000000', severity: 'HIGH' })]);
    expect(r.findings[0]!.explanation).toBe('Contratado 39,90 EUR, debitado 49,90 EUR: diferença de 10,00 EUR.');
  });

  it('supplier billed above contract and the bank matched the bill: one contract finding', () => {
    const r = audit({ billTotal: '47.99', debits: ['47.99'], terms: terms({ contractedAmount: '39.99' }) });
    expect(r.findings.map((f) => f.type)).toEqual(['CONTRACT_MISMATCH']);
  });

  it('bill matches the contract but the debit does not: payment finding only', () => {
    const r = audit({ billTotal: '39.90', debits: ['49.90'] });
    expect(r.findings.map((f) => f.type)).toEqual(['PAYMENT_MISMATCH']);
  });

  it('everything matches, including a bill paid in two debits', () => {
    expect(audit({ billTotal: '39.90', debits: ['20', '19.90'] }).status).toBe('CONFORMANT');
  });

  it('a bill without a located debit is a status, not an alert', () => {
    expect(audit({ billTotal: '39.90' })).toMatchObject({ status: 'PAYMENT_NOT_FOUND', findings: [] });
  });

  it('a partial payment alerts only after the due date', () => {
    const half = { billTotal: '39.90', debits: ['20'] };
    expect(audit({ ...half, dueDate: '2026-12-01' })).toMatchObject({ status: 'PARTIALLY_PAID', findings: [] });
    expect(audit({ ...half, dueDate: '2026-11-01' }).findings.map((f) => f.type)).toEqual(['PAYMENT_MISMATCH']);
  });

  it('respects the tolerance, including the exact boundary', () => {
    const t = terms({ toleranceAmount: '0.50' });
    expect(audit({ terms: t, debits: ['40.40'] }).status).toBe('CONFORMANT');
    expect(audit({ terms: t, debits: ['40.41'] }).status).toBe('DIVERGENT');
  });

  it('expects the discounted price until the end date and the full price after it', () => {
    const t = terms({ contractedAmount: '49.90', discountAmount: '10', discountEndsOn: '2026-10-31' });
    expect(expectedPrice(t, '2026-10-31').amount).toBe('39.900000');
    expect(expectedPrice(t, '2026-11-01').amount).toBe('49.900000');
    expect(expectedPrice(t, '2026-11-01').note).toContain('terminou a 2026-10-31');
  });

  it('names a discount that vanished while it should still apply', () => {
    const t = terms({ contractedAmount: '49.90', discountAmount: '10', discountEndsOn: '2026-12-31' });
    const r = audit({ terms: t, billTotal: '49.90', debits: ['49.90'] });
    expect(r.findings.map((f) => f.type)).toEqual(['DISCOUNT_DISAPPEARED']);
  });

  it('expects the price on every day of the term, the first and the last included, and on none outside it', () => {
    const t = terms({ startDate: '2026-01-01', endDate: '2026-12-31' });
    for (const date of ['2026-01-01', '2026-06-15', '2026-12-31']) expect(expectedPrice(t, date).amount).toBe('39.900000');
    for (const date of ['2025-12-31', '2027-01-01']) expect(expectedPrice(t, date).amount).toBeNull();
  });

  it('never invents an expectation for variable, missing or out-of-term contracts', () => {
    for (const t of [terms({ priceType: 'VARIABLE' }), terms({ contractedAmount: null }), terms({ endDate: '2026-09-30' }), null]) {
      const r = audit({ terms: t, debits: ['999'] });
      expect(r).toMatchObject({ contracted: null, status: 'NOT_COMPARABLE', findings: [] });
      expect(r.notes).toHaveLength(1);
    }
  });
});
