import { describe, expect, it } from 'vitest';
import { ErpUnavailableError } from './erp-client';
import {
  projectAccounts,
  projectBudgetStatus,
  projectCards,
  projectCategories,
  projectContracts,
  projectMovements,
  projectStatements,
} from './projections';

/** Synthetic rows shaped like the API responses (no real data). */
const account = {
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Conta Sintética',
  type: 'CHECKING',
  currency: 'EUR',
  institutionName: 'Banco Fictício',
  balance: '100.50',
  openingBalance: '0.00',
  sortOrder: 1,
  holderPersonId: '0190a000-0000-7000-8000-000000000009',
  iban: 'PT00 0000 0000 0000 0000 0000 0',
};

describe('projections: data minimisation', () => {
  it('accounts keep only what a balance question needs', () => {
    const [out] = projectAccounts([account]);
    expect(out).toEqual({
      id: account.id,
      name: 'Conta Sintética',
      type: 'CHECKING',
      currency: 'EUR',
      institutionName: 'Banco Fictício',
      balance: '100.50',
    });
    expect(JSON.stringify(out)).not.toMatch(/iban|holder|openingBalance/i);
  });

  it('movements drop responsibility, refund and installment internals', () => {
    const [out] = projectMovements({
      items: [
        {
          id: 't1',
          kind: 'EXPENSE',
          status: 'CLEARED',
          description: 'Supermercado sintético',
          date: '2026-12-01',
          merchant: 'Loja Fictícia',
          amount: '12.30',
          currency: 'EUR',
          category: { id: 'c1', name: 'Alimentação', type: 'EXPENSE' },
          accounts: [{ id: 'a1', name: 'Conta Sintética', kind: 'BANK', amount: '-12.30' }],
          responsiblePersonId: 'p1',
          refundLinked: '0.00',
          refundHistory: false,
          reversalOfId: null,
          installment: null,
        },
      ],
      nextCursor: 't1',
    }).items;
    expect(out).toMatchObject({ id: 't1', kind: 'EXPENSE', amount: '12.30', category: { name: 'Alimentação' } });
    expect(out).not.toHaveProperty('responsiblePersonId');
    expect(out).not.toHaveProperty('refundLinked');
    expect(out).not.toHaveProperty('installment');
  });

  it('cards drop the last four digits and the holder', () => {
    const [out] = projectCards([
      {
        id: 'k1',
        accountId: 'a9',
        name: 'Cartão Sintético',
        lastFour: '4242',
        currency: 'EUR',
        holderPersonId: 'p1',
        institutionName: 'Banco Fictício',
        creditLimit: '1000.00',
        currentDebt: '150.00',
        availableLimit: '850.00',
        closingDay: 20,
        paymentAccount: { id: 'a1', name: 'Conta Sintética' },
      },
    ]);
    expect(out).toEqual({
      id: 'k1',
      name: 'Cartão Sintético',
      currency: 'EUR',
      institutionName: 'Banco Fictício',
      creditLimit: '1000.00',
      currentDebt: '150.00',
      availableLimit: '850.00',
      closingDay: 20,
    });
  });

  it('contracts drop the people and the whole price history', () => {
    const [out] = projectContracts([
      {
        id: 'ct1',
        name: 'Telemóvel Sintético',
        isActive: true,
        priceType: 'FIXED',
        provider: { id: 'pr1', name: 'Operador Fictício', serviceType: 'TELECOM' },
        category: { id: 'c2', name: 'Telecomunicações' },
        expectedToday: '19.99',
        billCount: 3,
        holderPersonId: 'p1',
        responsiblePersonId: 'p2',
        priceHistory: [{ effectiveFrom: '2026-01-01', contractedAmount: '19.99' }],
      },
    ]);
    expect(out).toMatchObject({ id: 'ct1', name: 'Telemóvel Sintético', expectedToday: '19.99', billCount: 3 });
    expect(out).not.toHaveProperty('priceHistory');
    expect(out).not.toHaveProperty('holderPersonId');
    expect(out).not.toHaveProperty('responsiblePersonId');
  });

  it('statements keep the amounts and dates of the statement only', () => {
    const [out] = projectStatements([
      {
        id: 's1',
        periodStart: '2026-11-21',
        periodEnd: '2026-12-20',
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
        totalAmount: '150.00',
        paidAmount: '0.00',
        creditBroughtForward: '0.00',
        creditApplied: '0.00',
        creditCarriedForward: '0.00',
        outstanding: '150.00',
        currency: 'EUR',
        status: 'OPEN',
        transactions: [{ description: 'nunca devolvido' }],
      },
    ]);
    expect(out).toMatchObject({ id: 's1', dueDate: '2027-01-05', outstanding: '150.00', status: 'OPEN' });
    expect(out).not.toHaveProperty('transactions');
  });

  it('categories keep name, type and parent name only', () => {
    const [out] = projectCategories([
      { id: 'c1', name: 'Alimentação', type: 'EXPENSE', parentName: null, sortOrder: 2, isArchived: false },
    ]);
    expect(out).toEqual({ id: 'c1', name: 'Alimentação', type: 'EXPENSE', parentName: null });
  });

  // Shape as budgets.service.ts status() returns it. The earlier version of this test used an invented shape.
  it('budget status keeps the documented shape and drops anything else', () => {
    const lines = [
      {
        categoryId: 'c1',
        categoryName: 'Casa',
        planned: '400.00',
        spent: '120.00',
        grossSpent: '120.00',
        refunded: '0.00',
        available: '280.00',
        committed: '0.00',
        availableAfterCommitted: '280.00',
        usedPercent: '30.0',
        status: 'ok',
      },
    ];
    const totals = {
      planned: '400.00',
      spent: '120.00',
      available: '280.00',
      committed: '0.00',
      usedPercent: '30.0',
      status: 'ok',
      unbudgetedSpend: '0.00',
      totalSpent: '120.00',
      totalGross: '120.00',
      totalRefunded: '0.00',
    };
    const payload = {
      exists: true,
      period: { from: '2026-12-01', to: '2026-12-31' },
      currencies: ['EUR'],
      byCurrency: [{ currency: 'EUR', lines, totals }],
    };
    expect(projectBudgetStatus({ ...payload, householdId: 'h', budgetId: 'b' })).toEqual(payload);
  });
});

describe('projections: unexpected shapes are refused, not guessed', () => {
  it('a list that is not an array, or a page without items, is an unavailable error', () => {
    expect(() => projectAccounts({ not: 'a list' })).toThrow(ErpUnavailableError);
    expect(() => projectMovements({ nope: true })).toThrow(ErpUnavailableError);
    expect(() => projectBudgetStatus('text')).toThrow(ErpUnavailableError);
    expect(() => projectBudgetStatus(null)).toThrow(ErpUnavailableError);
  });
});
