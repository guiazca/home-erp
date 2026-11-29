// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BudgetPage } from './BudgetPage';
import { RecurringPage } from './RecurringPage';
import { UtilitiesPage } from './UtilitiesPage';
import { currentMonth } from '../lib/format';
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

const budgetRoute = `GET /budgets/status?month=${currentMonth()}-15`;
const budgetRoutes = {
  [budgetRoute]: { body: { exists: false, period: { from: '2026-11-01', to: '2026-11-30' }, currencies: [], byCurrency: [] } },
  'GET /categories/flat': empty,
};
const recurringRoutes = {
  'GET /recurring': empty,
  'GET /accounts': empty,
  'GET /categories/flat': empty,
  'GET /contracts': empty,
  'GET /people': empty,
};
const provider = { id: 'p1', name: 'Energia Fictícia', serviceType: 'electricity', country: 'PT' };
const utilityRoutes = {
  'GET /providers': { body: [provider] },
  'GET /bills/history/p1': empty,
  'GET /contracts': empty,
};

describe('failed reads on budgets, recurring charges and utility bills (UI-004)', () => {
  it('budget: a failed month is not a month without limits or spending', async () => {
    mockApi({ ...budgetRoutes, [budgetRoute]: FAILED });
    render(<BudgetPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Sem limites nem despesas neste mês.')).toBeNull();
  });

  it('budget: says so when the categories fail', async () => {
    mockApi({ ...budgetRoutes, 'GET /categories/flat': FAILED });
    render(<BudgetPage me={ME} />);
    await expectFailure();
  });

  it('recurring: a failed list is not «no recurring charges»', async () => {
    mockApi({ ...recurringRoutes, 'GET /recurring': FAILED });
    render(<RecurringPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há recorrências.')).toBeNull();
    expect(screen.queryByText('Sem vencimentos previstos.')).toBeNull();
  });

  it.each(['GET /accounts', 'GET /categories/flat'])('recurring: says so when %s fails', async (route) => {
    mockApi({ ...recurringRoutes, [route]: FAILED });
    render(<RecurringPage me={ME} />);
    await expectFailure();
  });

  it('recurring form: says so when the contracts fail', async () => {
    mockApi({ ...recurringRoutes, 'GET /contracts': FAILED });
    render(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    await expectFailure();
  });

  it('utilities: a failed list is not «no providers»', async () => {
    mockApi({ ...utilityRoutes, 'GET /providers': FAILED });
    render(<UtilitiesPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há fornecedores.')).toBeNull();
  });

  it('utilities: a failed history is not «no bills»', async () => {
    mockApi({ ...utilityRoutes, 'GET /bills/history/p1': FAILED });
    render(<UtilitiesPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há faturas deste fornecedor.')).toBeNull();
  });

  it('utility bill form: says so when the contracts fail', async () => {
    mockApi({ ...utilityRoutes, 'GET /contracts': FAILED });
    render(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    await expectFailure();
  });
});
