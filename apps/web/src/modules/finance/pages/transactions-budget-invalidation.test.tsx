// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi } from '../../../test-utils';

afterEach(() => {
  cleanup();
});

// Regression (QA 1.2, D1): the budget screen kept showing the old spend after a
// movement was cancelled from the transactions screen, because nothing marked
// ['budget'] as stale. The budget query is seeded here as if it had been opened.
describe('budget after changing transactions', () => {
  it('marks the budget stale when a movement is cancelled', async () => {
    const row = {
      id: 't1',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Supermercado ficticio',
      date: '2026-12-10',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
      amount: '10.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      installment: null,
    };
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
      'DELETE /finance/transactions/t1': { body: {} },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
    client.setQueryData(['budget', '2026-12'], { currencies: ['EUR'] });
    const router = createMemoryRouter([{ path: '*', element: <TransactionsPage me={ME} /> }]);
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /^Anular Supermercado ficticio/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'lançado em duplicado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular movimento' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    await waitFor(() => expect(client.getQueryState(['budget', '2026-12'])?.isInvalidated).toBe(true));
  });
});
