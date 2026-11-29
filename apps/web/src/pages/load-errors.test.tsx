// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from './DashboardPage';
import { InboxPage } from './InboxPage';
import { TransactionsPage } from './TransactionsPage';
import { TransferPairingPage } from './TransferPairingPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A failed read must never be presented as «there is nothing» (UI-004). */
const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };
const empty = { body: [] };

const render = (page: ReactElement) => renderWithClient(<MemoryRouter>{page}</MemoryRouter>);

const expectFailure = async () => {
  await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent).join(' ')).toContain('Falha fictícia do servidor.'));
};

const transactionRoutes = {
  'GET /accounts': empty,
  'GET /categories/flat': empty,
  'GET /cards': empty,
  'GET /transactions?limit=100': { body: { items: [], nextCursor: null } },
};

describe('failed reads on the everyday screens (UI-004)', () => {
  it('transactions: a failed list is an error, not an empty ledger', async () => {
    mockApi({ ...transactionRoutes, 'GET /transactions?limit=100': FAILED });
    render(<TransactionsPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Sem transações.')).toBeNull();
    expect(screen.queryByText(/Registe a primeira/)).toBeNull();
  });

  it.each(['GET /accounts', 'GET /categories/flat', 'GET /cards'])('transactions: says so when %s fails', async (route) => {
    mockApi({ ...transactionRoutes, [route]: FAILED });
    render(<TransactionsPage me={ME} />);
    await expectFailure();
  });

  it('dashboard: a failed summary does not stay loading for ever', async () => {
    mockApi({ 'GET /dashboard/summary': FAILED });
    render(<DashboardPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('A carregar…')).toBeNull();
  });

  it('attention: a failed list is not «nothing needs attention»', async () => {
    mockApi({ 'GET /inbox': FAILED });
    render(<InboxPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Nada precisa da sua atenção.')).toBeNull();
  });

  it('transfer pairing: a failed list is not «nothing to pair»', async () => {
    mockApi({ 'GET /transfers/candidates': FAILED });
    render(<TransferPairingPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Não há transferências por emparelhar.')).toBeNull();
  });
});
