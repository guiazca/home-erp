import { describe, expect, it } from 'vitest';
import type { BudgetCurrencyStatus } from '../budgets/budgets.service';
import { budgetAlertDrafts } from './budget-alert-drafts';

const line = (categoryId: string, categoryName: string, status: BudgetCurrencyStatus['lines'][number]['status']) => ({
  categoryId,
  categoryName,
  planned: '100.00',
  spent: '0.00',
  grossSpent: '0.00',
  refunded: '0.00',
  available: '0.00',
  committed: '0.00',
  availableAfterCommitted: '0.00',
  usedPercent: '0.0',
  status,
});

describe('budgetAlertDrafts', () => {
  it('warns at 80% with the 80 key, and at 100% with the 100 key; OK lines are silent', () => {
    const drafts = budgetAlertDrafts(
      [
        {
          currency: 'BRL',
          lines: [line('c1', 'Mercado', 'NEAR'), line('c2', 'Lazer', 'OVER'), line('c3', 'Luz', 'OK')],
          totals: {} as BudgetCurrencyStatus['totals'],
        },
      ],
      '2027-01-01',
    );
    expect(drafts).toEqual([
      { key: 'budget:c1:BRL:2027-01-01:80', kind: 'BUDGET_LIMIT', params: { name: 'Mercado', percent: '80' }, link: '/orcamento' },
      { key: 'budget:c2:BRL:2027-01-01:100', kind: 'BUDGET_LIMIT', params: { name: 'Lazer', percent: '100' }, link: '/orcamento' },
    ]);
  });
});
