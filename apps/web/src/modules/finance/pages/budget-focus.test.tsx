// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BudgetPage } from './BudgetPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BudgetCurrencyStatus, BudgetLineStatus, BudgetStatus, Category } from '../../../lib/api';
import { currentMonth } from '../../../lib/format';

// Keyboard users open these forms from a button: focus must move into the form, and back to a
// button when the form closes (UI-013).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MONTH = currentMonth();
const STATUS_URL = `GET /finance/budgets/status?month=${MONTH}-15`;

const categories: Category[] = [
  { id: 'main-food', name: 'Alimentação', type: 'EXPENSE', parentId: null, path: 'Alimentação' },
  { id: 'c-groceries', name: 'Supermercado', type: 'EXPENSE', parentId: 'main-food', path: 'Alimentação › Supermercado' },
];

const groceries: BudgetLineStatus = {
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
  lines: [groceries],
  totals: {
    planned: '200.000000',
    spent: '150.000000',
    available: '50.000000',
    committed: '0.000000',
    usedPercent: '75.00',
    status: 'OK',
  },
} as unknown as BudgetCurrencyStatus;

const status: BudgetStatus = {
  exists: true,
  period: { from: `${MONTH}-01`, to: `${MONTH}-30` },
  currencies: ['EUR'],
  byCurrency: [currency],
};

function renderPage() {
  mockApi({
    'GET /finance/categories/flat': { body: categories },
    [STATUS_URL]: { body: status },
  });
  return renderWithClient(<BudgetPage me={ME} />);
}

describe('budget forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Novo limite»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Novo limite' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo limite mensal', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus into the amount field after «Editar limite» on a line', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Editar limite' });
    trigger.focus();
    fireEvent.click(trigger);
    const field = screen.getByLabelText('Novo limite (EUR)');
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it('moves the focus back to «Editar limite» when the line edit is cancelled', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar limite' }));
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    const edit = await screen.findByRole('button', { name: 'Editar limite' });
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });
});
