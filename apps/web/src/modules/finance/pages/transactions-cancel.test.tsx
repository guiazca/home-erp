// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('cancelling from the transactions screen', () => {
  it('asks for a reason before sending anything', async () => {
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
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
      'DELETE /finance/transactions/t1': { body: {} },
    });
    renderWithClient(<TransactionsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Anular Café fictício/ }));
    const dialog = screen.getByRole('dialog');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'lançado em duplicado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular movimento' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ reason: 'lançado em duplicado' }));
  });
});

describe('voiding a whole installment purchase', () => {
  it('confirms, then voids by the plan of the row', async () => {
    const row = {
      id: 't1',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Televisão fictícia (2/3)',
      date: '2026-11-10',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Cartão', kind: 'LIABILITY', amount: '-1.000000' }],
      amount: '1.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      installment: { planId: 'p1', sequence: 2, total: 3, planDescription: 'Televisão fictícia' },
    };
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
      'DELETE /finance/transactions/installment-plans/p1': { body: {} },
    });
    renderWithClient(<TransactionsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Anular a compra parcelada/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('3 prestações');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'devolvida à loja' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular compra inteira' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ reason: 'devolvida à loja' }));
  });
});
