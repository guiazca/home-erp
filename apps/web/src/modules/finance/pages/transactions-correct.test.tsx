// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const category = { id: 'cat1', name: 'Alimentação', type: 'EXPENSE', parentId: 'root', path: 'Despesas / Alimentação' };
const plain = {
  id: 't1',
  kind: 'EXPENSE',
  status: 'CLEARED',
  description: 'Café fictício',
  date: '2026-11-10',
  merchant: null,
  category: { id: 'cat1', name: 'Alimentação', type: 'EXPENSE' },
  accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
  amount: '1.000000',
  currency: 'EUR',
  refundLinked: '0.000000',
  installment: null,
};
const routes = (rows: unknown[]) => ({
  'GET /finance/accounts': { body: [] },
  'GET /finance/categories/flat': { body: [category] },
  'GET /finance/cards': { body: [] },
  'GET /finance/transactions?limit=100': { body: { items: rows, nextCursor: null } },
});

describe('correcting an expense from the transactions screen', () => {
  it('offers the correction only for a plain bank expense, not for an installment', async () => {
    const installment = {
      ...plain,
      id: 't2',
      description: 'Parcela fictícia',
      installment: { sequence: 1, total: 3, planDescription: 'Compra' },
    };
    mockApi(routes([plain, installment]));
    renderWithClient(<TransactionsPage me={ME} />);

    expect(await screen.findByRole('button', { name: /^Corrigir Café fictício/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Corrigir Parcela fictícia/ })).toBeNull();
  });

  it('opens prefilled with the original and sends the corrected expense with its reason', async () => {
    const calls = mockApi({
      ...routes([plain]),
      'POST /finance/transactions/t1/correct': { body: { id: 't9', cancelledId: 't1', correlationId: 'c' } },
    });
    renderWithClient(<TransactionsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Corrigir Café fictício/ }));
    const amount = screen.getByLabelText<HTMLInputElement>(/Valor/);
    expect(amount.value).toBe('1,00');
    fireEvent.change(amount, { target: { value: '12,50' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Café corrigido' } });
    fireEvent.change(screen.getByLabelText(/Motivo da correção/), { target: { value: 'valor errado no talão' } });
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/transactions/t1/correct')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/transactions/t1/correct')!.body;
    expect(body).toEqual({
      accountId: 'a',
      categoryId: 'cat1',
      amount: '12.50',
      currency: 'EUR',
      date: '2026-11-10',
      description: 'Café corrigido',
      reason: 'valor errado no talão',
    });
  });
});
