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

describe('unpairing from the transactions screen (FIN-019)', () => {
  it('offers to undo the pairing instead of cancelling, and asks for a reason', async () => {
    const row = {
      id: 't2',
      kind: 'CARD_PAYMENT',
      status: 'CLEARED',
      description: 'Pagamento fictício',
      date: '2026-11-10',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
      amount: '1.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      installment: null,
      paired: true,
    };
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
      'POST /finance/transfers/t2/unpair': { body: {} },
    });
    renderWithClient(<TransactionsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Desfazer o emparelhamento de Pagamento fictício/ }));
    expect(screen.queryByRole('button', { name: /^Anular Pagamento/ })).toBeNull();
    const dialog = screen.getByRole('dialog');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'emparelhado por engano' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Desfazer emparelhamento' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'emparelhado por engano' }));
  });
});
