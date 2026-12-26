// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { DashboardPage } from './DashboardPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { DashboardSummary } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const summary: DashboardSummary = {
  baseCurrency: 'EUR',
  locale: 'pt-PT',
  period: { from: '2026-11-01', to: '2026-11-30' },
  balancesByCurrency: { EUR: '1000.000000' },
  accounts: [
    {
      id: 'a',
      name: 'Conta',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      country: null,
      institutionName: null,
      balance: '1000.000000',
      status: 'ACTIVE',
    },
  ],
  month: {
    income: '0.000000',
    expense: '40.000000',
    grossExpense: '40.000000',
    refunds: '0.000000',
    net: '-40.000000',
    byCurrency: [
      {
        currency: 'BRL',
        income: '1000.000000',
        expense: '300.000000',
        grossExpense: '360.000000',
        refunds: '60.000000',
        net: '700.000000',
      },
      { currency: 'EUR', income: '0.000000', expense: '40.000000', grossExpense: '40.000000', refunds: '0.000000', net: '-40.000000' },
    ],
    unconverted: [{ currency: 'BRL', income: '1000.000000', expense: '300.000000' }],
  },
  upcoming: {
    items: [
      {
        kind: 'INSTALLMENT',
        label: 'Compra (1/3)',
        dueDate: '2026-11-28',
        amount: '100.000000',
        currency: 'EUR',
        includedInStatement: true,
      },
    ],
    totalByCurrency: { EUR: '100.000000' },
  },
  cards: [],
  topCategories: [],
};

describe('DashboardPage', () => {
  it('shows the report totals in the base currency, each original currency apart, and flags installments', async () => {
    mockApi({ 'GET /finance/dashboard/summary': { body: summary } });
    renderWithClient(<DashboardPage me={ME} />);

    // The main figures are the monthly report's, in the base currency (FIN-010).
    expect(await screen.findByText('Despesas do mês')).toBeTruthy();
    expect(screen.queryByText('Despesas do mês BRL')).toBeNull();
    expect(screen.getByText(/Totais convertidos para EUR.*BRL: receitas.*Sem taxa de câmbio, fora dos totais: BRL/)).toBeTruthy();
    expect(screen.getByText('Parcela · já na fatura')).toBeTruthy();
    expect(screen.getByText('Transferências não contam')).toBeTruthy();
    // With one currency chosen, its own figures; gross and refunds are told apart where there are refunds.
    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'BRL' } });
    expect(screen.getByText(/Brutas 360,00\s*R\$ · reembolsos 60,00\s*R\$/)).toBeTruthy();
  });

  it('labels each card statement status as the cards page does', async () => {
    const statuses = ['OPEN', 'CLOSED', 'PARTIALLY_PAID', 'OVERDUE', 'PAID'];
    const cards: DashboardSummary['cards'] = statuses.map((status) => ({
      id: status,
      name: `Card ${status}`,
      currency: 'EUR',
      creditLimit: null,
      owed: '50.00',
      overdue: status === 'OVERDUE' ? '50.00' : '0.00',
      overdueCount: status === 'OVERDUE' ? 1 : 0,
      currentStatement: {
        id: `s-${status}`,
        closingDate: '2026-11-25',
        dueDate: '2026-12-08',
        total: '50.000000',
        outstanding: '50.000000',
        creditApplied: '0.000000',
        status,
      },
    }));
    mockApi({ 'GET /finance/dashboard/summary': { body: { ...summary, cards } } });
    renderWithClient(<DashboardPage me={ME} />);

    await screen.findByText('Card OPEN');
    const badges = statuses.map((status) => {
      const badge = screen.getByText(`Card ${status}`).closest('tr')?.querySelector('.badge');
      return [badge?.textContent, badge?.className];
    });
    expect(badges).toEqual([
      ['Em aberto', 'badge badge--neutral'],
      ['Fechada', 'badge badge--neutral'],
      ['Parcialmente paga', 'badge badge--warning'],
      ['Vencida', 'badge badge--negative'],
      ['Paga', 'badge badge--positive'],
    ]);
  });
  // Regression (QA 1.2, D2): «Em aberto» showed the whole card debt next to one statement.
  it('shows the open part of the statement in «Em aberto» and the whole card debt with its own label', async () => {
    const card: DashboardSummary['cards'][number] = {
      id: 'c1',
      name: 'Visa Ficticio',
      currency: 'EUR',
      creditLimit: null,
      owed: '820.00',
      overdue: '0.00',
      overdueCount: 0,
      currentStatement: {
        id: 's1',
        closingDate: '2026-12-10',
        dueDate: '2027-01-05',
        total: '520.000000',
        outstanding: '420.000000',
        creditApplied: '0.000000',
        status: 'PARTIALLY_PAID',
      },
    };
    mockApi({ 'GET /finance/dashboard/summary': { body: { ...summary, cards: [card] } } });
    renderWithClient(<DashboardPage me={ME} />);

    const row = (await screen.findByText('Visa Ficticio')).closest('tr')!;
    const outstanding = row.querySelectorAll('td')[4]!;
    expect(outstanding.firstChild?.textContent).toMatch(/^420,00/);
    expect(outstanding.textContent).toContain('Dívida total: 820,00');
  });
});

describe('DashboardPage monthly trend', () => {
  const trend: DashboardSummary['monthlyTrend'] = [
    {
      month: '2026-10',
      total: { currency: 'EUR', income: '0.000000', expense: '0.000000' },
      unconverted: [{ currency: 'BRL', income: '1000.000000', expense: '0.000000' }],
      byCurrency: [{ currency: 'BRL', income: '1000.000000', expense: '0.000000' }],
    },
    {
      month: '2026-11',
      total: { currency: 'EUR', income: '0.000000', expense: '40.000000' },
      unconverted: [{ currency: 'BRL', income: '0.000000', expense: '300.000000' }],
      byCurrency: [
        { currency: 'BRL', income: '0.000000', expense: '300.000000' },
        { currency: 'EUR', income: '0.000000', expense: '40.000000' },
      ],
    },
  ];

  it('draws one chart per currency, labelled for screen readers, with the values in a table', async () => {
    mockApi({ 'GET /finance/dashboard/summary': { body: { ...summary, monthlyTrend: trend } } });
    renderWithClient(<DashboardPage me={ME} />);

    expect(await screen.findByText('Evolução dos últimos 6 meses')).toBeTruthy();
    const brl = screen.getByRole('img', { name: /Receitas e despesas de BRL/ });
    const eur = screen.getByRole('img', { name: /Receitas e despesas de EUR/ });
    expect(brl.querySelectorAll('rect.trend__bar')).toHaveLength(4);
    expect(eur.querySelectorAll('rect.trend__bar')).toHaveLength(4);
    // Every value is also in the table alternative; EUR and BRL are never added together.
    const brlFigure = brl.closest('figure')!;
    expect(brlFigure.querySelector('td')?.textContent).toBe('out.');
    expect(brlFigure.textContent).toMatch(/1\s000,00\s*R\$/);
    expect(brlFigure.textContent).toMatch(/300,00\s*R\$/);
    expect(eur.closest('figure')!.textContent).toMatch(/40,00\s*€/);
  });

  it('says so when there are no movements in the window', async () => {
    mockApi({
      'GET /finance/dashboard/summary': {
        body: {
          ...summary,
          monthlyTrend: [
            { month: '2026-10', total: { currency: 'EUR', income: '0.000000', expense: '0.000000' }, unconverted: [], byCurrency: [] },
          ],
        },
      },
    });
    renderWithClient(<DashboardPage me={ME} />);

    expect(await screen.findByText('Ainda não há movimentos nos últimos 6 meses.')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Receitas e despesas/ })).toBeNull();
  });
});

describe('DashboardPage balance evolution', () => {
  it('shows the month-end balances of the chosen currency', async () => {
    mockApi({
      'GET /finance/dashboard/summary': {
        body: { ...summary, balanceTrend: [{ month: '2026-11', byCurrency: [{ currency: 'EUR', balance: '1060.000000' }] }] },
      },
    });
    renderWithClient(<DashboardPage me={ME} />);

    expect(await screen.findByRole('heading', { name: 'Evolução dos saldos (fim de cada mês)' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Saldo de EUR/ })).toBeTruthy();
  });
});

describe('DashboardPage filters', () => {
  it('shows only the chosen currency, never mixing the two', async () => {
    mockApi({ 'GET /finance/dashboard/summary': { body: summary } });
    renderWithClient(<DashboardPage me={ME} />);

    expect(await screen.findByText('Despesas do mês')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'EUR' } });
    expect(screen.queryByText(/300,00\s*R\$/)).toBeNull();
    // With one currency the label drops its suffix; the value is what proves the EUR figure is shown.
    expect(screen.getAllByText(/40,00\s*€/).length).toBeGreaterThan(0);
  });

  it('asks the server for the chosen month and returns to the current month on request', async () => {
    const calls = mockApi({
      'GET /finance/dashboard/summary': { body: summary },
      'GET /finance/dashboard/summary?month=2026-10': { body: { ...summary, period: { from: '2026-10-01', to: '2026-10-31' } } },
    });
    renderWithClient(<DashboardPage me={ME} />);

    await screen.findByText('Despesas do mês');
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-10' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/dashboard/summary?month=2026-10')).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Mês em curso' }));
    expect(screen.queryByRole('button', { name: 'Mês em curso' })).toBeNull();
  });

  it('asks the server for the chosen account and category, and clears them together', async () => {
    const calls = mockApi({
      'GET /finance/dashboard/summary': { body: summary },
      'GET /finance/dashboard/summary?accountId=a': { body: summary },
      'GET /finance/dashboard/summary?accountId=a&categoryId=c1': { body: summary },
      'GET /finance/categories/flat': { body: [{ id: 'c1', name: 'Luz', type: 'EXPENSE', parentId: null, path: 'Casa / Luz' }] },
    });
    renderWithClient(<DashboardPage me={ME} />);

    await screen.findByText('Despesas do mês');
    fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/dashboard/summary?accountId=a')).toBe(true));
    await screen.findByRole('option', { name: 'Casa / Luz' });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c1' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/dashboard/summary?accountId=a&categoryId=c1')).toBe(true));

    fireEvent.click(await screen.findByRole('button', { name: 'Limpar conta e categoria' }));
    expect(screen.getByLabelText('Conta')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Categoria')).toHaveProperty('value', '');
  });
});
