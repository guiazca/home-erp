// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BackupPage } from '../../../platform/pages/BackupPage';
import { BudgetPage } from './BudgetPage';
import { ContractsPage } from './ContractsPage';
import { InvestmentsPage } from './InvestmentsPage';
import { RulesPage } from './RulesPage';
import { RecurringPage } from './RecurringPage';
import { UtilitiesPage } from './UtilitiesPage';
import { currentMonth } from '../../../lib/format';
import { DashboardPage } from './DashboardPage';
import { InboxPage } from './InboxPage';
import { TransactionsPage } from './TransactionsPage';
import { TransferPairingPage } from './TransferPairingPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A failed read must never be presented as «there is nothing» (UI-004). */
const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };
const empty = { body: [] };

const render = (page: ReactElement) => renderWithClient(page);

const expectFailure = async () => {
  await waitFor(() =>
    expect(
      screen
        .getAllByRole('alert')
        .map((a) => a.textContent)
        .join(' '),
    ).toContain('Falha fictícia do servidor.'),
  );
};

const transactionRoutes = {
  'GET /finance/accounts': empty,
  'GET /finance/categories/flat': empty,
  'GET /finance/cards': empty,
  'GET /finance/transactions?limit=100': { body: { items: [], nextCursor: null } },
};

describe('failed reads on the everyday screens (UI-004)', () => {
  it('transactions: a failed list is an error, not an empty ledger', async () => {
    mockApi({ ...transactionRoutes, 'GET /finance/transactions?limit=100': FAILED });
    render(<TransactionsPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Sem transações.')).toBeNull();
    expect(screen.queryByText(/Registe a primeira/)).toBeNull();
  });

  it.each(['GET /finance/accounts', 'GET /finance/categories/flat', 'GET /finance/cards'])(
    'transactions: says so when %s fails',
    async (route) => {
      mockApi({ ...transactionRoutes, [route]: FAILED });
      render(<TransactionsPage me={ME} />);
      await expectFailure();
    },
  );

  it('dashboard: a failed summary does not stay loading for ever', async () => {
    mockApi({ 'GET /finance/dashboard/summary': FAILED });
    render(<DashboardPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('A carregar…')).toBeNull();
  });

  it('attention: a failed list is not «nothing needs attention»', async () => {
    mockApi({ 'GET /finance/inbox': FAILED });
    render(<InboxPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Nada precisa da sua atenção.')).toBeNull();
  });

  it('transfer pairing: a failed list is not «nothing to pair»', async () => {
    mockApi({ 'GET /finance/transfers/candidates': FAILED });
    render(<TransferPairingPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Não há transferências por emparelhar.')).toBeNull();
  });
});

const budgetRoute = `GET /finance/budgets/status?month=${currentMonth()}-15`;
const budgetRoutes = {
  [budgetRoute]: { body: { exists: false, period: { from: '2026-11-01', to: '2026-11-30' }, currencies: [], byCurrency: [] } },
  'GET /finance/categories/flat': empty,
};
const recurringRoutes = {
  'GET /finance/recurring': empty,
  'GET /finance/accounts': empty,
  'GET /finance/categories/flat': empty,
  'GET /finance/contracts': empty,
  'GET /people': empty,
};
const provider = { id: 'p1', name: 'Energia Fictícia', serviceType: 'electricity', country: 'PT' };
const utilityRoutes = {
  'GET /finance/providers': { body: [provider] },
  'GET /finance/bills/history/p1': empty,
  'GET /finance/contracts': empty,
};

describe('failed reads on budgets, recurring charges and utility bills (UI-004)', () => {
  it('budget: a failed month is not a month without limits or spending', async () => {
    mockApi({ ...budgetRoutes, [budgetRoute]: FAILED });
    render(<BudgetPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Sem limites nem despesas neste mês.')).toBeNull();
  });

  it('budget: says so when the categories fail', async () => {
    mockApi({ ...budgetRoutes, 'GET /finance/categories/flat': FAILED });
    render(<BudgetPage me={ME} />);
    await expectFailure();
  });

  it('recurring: a failed list is not «no recurring charges»', async () => {
    mockApi({ ...recurringRoutes, 'GET /finance/recurring': FAILED });
    render(<RecurringPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há recorrências.')).toBeNull();
    expect(screen.queryByText('Sem vencimentos previstos.')).toBeNull();
  });

  it.each(['GET /finance/accounts', 'GET /finance/categories/flat'])('recurring: says so when %s fails', async (route) => {
    mockApi({ ...recurringRoutes, [route]: FAILED });
    render(<RecurringPage me={ME} />);
    await expectFailure();
  });

  it('recurring form: says so when the contracts fail', async () => {
    mockApi({ ...recurringRoutes, 'GET /finance/contracts': FAILED });
    render(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    await expectFailure();
  });

  it('utilities: a failed list is not «no providers»', async () => {
    mockApi({ ...utilityRoutes, 'GET /finance/providers': FAILED });
    render(<UtilitiesPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há fornecedores.')).toBeNull();
  });

  it('utilities: a failed history is not «no bills»', async () => {
    mockApi({ ...utilityRoutes, 'GET /finance/bills/history/p1': FAILED });
    render(<UtilitiesPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há faturas deste fornecedor.')).toBeNull();
  });

  it('utility bill form: says so when the contracts fail', async () => {
    mockApi({ ...utilityRoutes, 'GET /finance/contracts': FAILED });
    render(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    await expectFailure();
  });
});

const rulesRoutes = { 'GET /finance/categorization/rules': empty, 'GET /finance/categories/flat': empty };
const investmentRoutes = {
  'GET /finance/investments/portfolios': empty,
  'GET /finance/investments/institutions': empty,
  'GET /finance/investments/assets': empty,
};

const backupStatus = {
  config: {
    destinationId: 'default',
    schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 14 },
    nextRun: null,
  },
  destinations: [{ id: 'default', ok: true }],
  running: null,
  maintenance: null,
  timezone: 'Europe/Lisbon',
  appVersion: '0.4.0',
};
const backupRoutes = { 'GET /backup/status': { body: backupStatus }, 'GET /backup/backups': empty, 'GET /backup/jobs': empty };

const contract = {
  id: 'c1',
  name: 'Internet Fictícia',
  provider: { id: 'p1', name: 'Telecom Fictícia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: null,
  contractedAmount: '39.900000',
  discountAmount: null,
  toleranceAmount: '0.000000',
  expectedToday: '39.900000',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  endDate: null,
  promoEndsOn: null,
  isActive: true,
  billCount: 0,
};
const contractRoutes = {
  'GET /finance/contracts': { body: [contract] },
  'GET /finance/providers': {
    body: [{ ...provider, name: 'Telecom Fictícia', notes: null, isActive: true, contractCount: 1, billCount: 0 }],
  },
  'GET /finance/categories/flat': empty,
  'GET /people': empty,
  'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
  'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
  'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': { body: { items: [] } },
};

describe('failed reads on rules, investments, backups and contract checks (UI-004)', () => {
  it('rules: a failed list is not «no rules»', async () => {
    mockApi({ ...rulesRoutes, 'GET /finance/categorization/rules': FAILED });
    render(<RulesPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText('Ainda não há regras.')).toBeNull();
  });

  it('rules: says so when the categories fail', async () => {
    mockApi({ ...rulesRoutes, 'GET /finance/categories/flat': FAILED });
    render(<RulesPage me={ME} />);
    await expectFailure();
  });

  it.each([
    ['GET /finance/investments/portfolios', 'Ainda não há carteiras.'],
    ['GET /finance/investments/assets', 'Ainda não há ativos.'],
  ])('investments: a failed %s is not an empty registry', async (route, claim) => {
    mockApi({ ...investmentRoutes, [route]: FAILED });
    render(<InvestmentsPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText(claim)).toBeNull();
  });

  it('investments: says so when the institutions fail', async () => {
    mockApi({ ...investmentRoutes, 'GET /finance/investments/institutions': FAILED });
    render(<InvestmentsPage me={ME} />);
    await expectFailure();
  });

  it.each([
    ['GET /backup/backups', 'Ainda não há backups neste destino.'],
    ['GET /backup/jobs', 'Ainda não há operações registadas.'],
  ])('backups: a failed %s is not «there is none»', async (route, claim) => {
    mockApi({ ...backupRoutes, [route]: FAILED });
    render(<BackupPage me={ME} />);
    await expectFailure();
    expect(screen.queryByText(claim)).toBeNull();
  });

  it('backups: a failed job log is not «no log»', async () => {
    const job = {
      id: 'j1',
      kind: 'backup',
      status: 'succeeded',
      startedAt: '2026-11-27T03:00:00Z',
      finishedAt: null,
      sizeBytes: null,
      backupName: null,
      trigger: 'manual',
      error: null,
    };
    mockApi({ ...backupRoutes, 'GET /backup/jobs': { body: [job] }, 'GET /backup/jobs/j1': FAILED });
    render(<BackupPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registo' }));
    await expectFailure();
    expect(screen.queryByText('Sem registo.')).toBeNull();
  });

  it.each(['GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200', 'GET /finance/contracts/c1/bills'])(
    'contract checks: says so when %s fails',
    async (route) => {
      mockApi({ ...contractRoutes, [route]: FAILED });
      render(<ContractsPage me={ME} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
      await expectFailure();
      if (route.endsWith('/finance/bills')) expect(screen.queryByRole('option', { name: 'Sem faturas neste contrato' })).toBeNull();
    },
  );

  it.each(['GET /finance/contracts/c1/history', 'GET /finance/categories/flat'])('contract form: says so when %s fails', async (route) => {
    mockApi({ ...contractRoutes, [route]: FAILED });
    render(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await expectFailure();
  });
});
