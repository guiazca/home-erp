// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
const EXPENSE = {
  id: 't1', kind: 'EXPENSE', status: 'CLEARED', description: 'Café fictício', date: '2026-11-10', merchant: null,
  category: null, accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }], amount: '1.000000',
  currency: 'EUR', refundLinked: '0.000000', installment: null,
};
const INCOME = {
  ...EXPENSE, id: 't2', kind: 'INCOME', description: 'Receita fictícia', category: null,
  accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '5.000000' }], amount: '5.000000',
};

const open = (me: typeof ME) => {
  const calls: FetchCall[] = mockApi({
    'GET /accounts': { body: [] },
    'GET /categories/flat': { body: [] },
    'GET /cards': { body: [] },
    'GET /transactions?limit=100': { body: { items: [EXPENSE, INCOME], nextCursor: null } },
  });
  renderWithClient(
    <MemoryRouter>
      <TransactionsPage me={me} />
    </MemoryRouter>,
  );
  return calls;
};

const WRITE_BUTTONS = ['Despesa', 'Receita', 'Transferência', 'Parcelado'];

describe('transactions screen for a read-only member (UI-009)', () => {
  it('shows no creation buttons and no cancel action, but keeps the list and the export', async () => {
    open(READER);
    await screen.findByText('Café fictício');
    for (const name of WRITE_BUTTONS) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /^Anular / })).toBeNull();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeTruthy();
  });

  it('shows no category selector on the rows, and no «Reembolso…» entry on an income', async () => {
    open(READER);
    await screen.findByText('Receita fictícia');
    expect(screen.queryByRole('combobox', { name: /^Categoria de / })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reembolso/ })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    await screen.findByText('Café fictício');
    for (const name of WRITE_BUTTONS) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: /^Anular Café fictício/ })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /^Categoria de Café fictício/ })).toBeTruthy();
  });
});
