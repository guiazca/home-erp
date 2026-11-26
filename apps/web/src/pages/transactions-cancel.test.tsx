// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('cancelling from the transactions screen', () => {
  it('asks for a reason before sending anything', async () => {
    const row = {
      id: 't1', kind: 'EXPENSE', status: 'CLEARED', description: 'Café fictício', date: '2026-11-10', merchant: null,
      category: null, accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }], amount: '1.000000',
      currency: 'EUR', refundLinked: '0.000000', installment: null,
    };
    const calls = mockApi({
      'GET /accounts': { body: [] },
      'GET /categories/flat': { body: [] },
      'GET /cards': { body: [] },
      'GET /transactions?limit=100': { body: { items: [row], nextCursor: null } },
      'DELETE /transactions/t1': { body: {} },
    });
    renderWithClient(
      <MemoryRouter>
        <TransactionsPage me={ME} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Anular Café fictício/ }));
    const dialog = screen.getByRole('dialog');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'lançado em duplicado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular movimento' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ reason: 'lançado em duplicado' }));
  });
});
