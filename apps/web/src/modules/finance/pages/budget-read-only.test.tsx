// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { BudgetPage } from './BudgetPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BudgetCurrencyStatus, BudgetLineStatus, BudgetStatus, Category, Me } from '../../../lib/api';
import { currentMonth } from '../../../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };
const MONTH = currentMonth();

const categories: Category[] = [
  { id: 'c-groceries', name: 'Supermercado', type: 'EXPENSE', parentId: 'main-food', path: 'Alimentação › Supermercado' },
];

const line: BudgetLineStatus = {
  categoryId: 'c-groceries',
  categoryName: 'Supermercado',
  planned: '200.000000',
  spent: '150.000000',
  grossSpent: '150.000000',
  refunded: '0.000000',
  available: '50.000000',
  committed: '0.000000',
  availableAfterCommitted: '50.000000',
  usedPercent: '75.00',
  status: 'OK',
};

const currency: BudgetCurrencyStatus = {
  currency: 'EUR',
  lines: [line],
  totals: {
    planned: '200.000000',
    spent: '150.000000',
    available: '50.000000',
    committed: '0.000000',
    usedPercent: '75.00',
    status: 'OK',
    unbudgetedSpend: '0.000000',
    totalSpent: '150.000000',
    totalGross: '150.000000',
    totalRefunded: '0.000000',
  },
};

const body: BudgetStatus = {
  exists: true,
  period: { from: `${MONTH}-01`, to: `${MONTH}-30` },
  currencies: ['EUR'],
  byCurrency: [currency],
};

const open = (me: Me) => {
  mockApi({
    [`GET /finance/budgets/status?month=${MONTH}-15`]: { body },
    'GET /finance/categories/flat': { body: categories },
  });
  renderWithClient(<BudgetPage me={me} />);
};

describe('budget screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows the limits but no create, edit or delete actions', async () => {
    open(READER);
    expect(await screen.findByText('Supermercado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo limite' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar limite' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar limite' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByText('Supermercado')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo limite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar limite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar limite' })).toBeTruthy();
  });
});
