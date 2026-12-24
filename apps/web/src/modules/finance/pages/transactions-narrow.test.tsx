// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// jsdom has no layout: this only holds the markup the narrow layout depends on.
// That the amounts are really visible is measured in a browser.
describe('the transaction list on narrow screens (UI-010)', () => {
  it('reflows into labelled rows instead of hiding the amount behind a scroll', async () => {
    const row = {
      id: 't1',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Café fictício',
      date: '2026-11-10',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
      amount: '1.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      installment: null,
    };
    mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
    });
    renderWithClient(<TransactionsPage me={ME} />);
    const table = (await screen.findByText('Café fictício')).closest('table')!;
    expect(table.classList.contains('table--reflow')).toBe(true);
    expect(table.parentElement!.classList.contains('table-wrap--reflow')).toBe(true);
    const labels = [...table.querySelectorAll('tbody td')].map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual(['Data', 'Descrição', 'Categoria', 'Conta', 'Tipo', 'Valor', null]);
  });
  it('keeps the column headers and the named action column for screen readers', async () => {
    const row = {
      id: 't2',
      kind: 'INCOME',
      status: 'CLEARED',
      description: 'Salário fictício',
      date: '2026-11-11',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '1.000000' }],
      amount: '1.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      installment: null,
    };
    mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
    });
    renderWithClient(<TransactionsPage me={ME} />);
    const table = (await screen.findByText('Salário fictício')).closest('table')!;
    // The reflow hides the header row visually only: it must stay in the accessibility tree.
    const headers = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() || th.getAttribute('aria-label'));
    expect(headers).toEqual(['Data', 'Descrição', 'Categoria', 'Conta', 'Tipo', 'Valor', 'Ações']);
    const amountCell = table.querySelector('tbody td.num')!;
    expect(amountCell.getAttribute('data-label')).toBe('Valor');
  });
});
