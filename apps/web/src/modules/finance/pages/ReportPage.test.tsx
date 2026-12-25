// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ReportPage } from './ReportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { currentMonth } from '../../../lib/format';
import type { BalanceReport, CurrencyReport, MonthlyReport } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MONTH = `${currentMonth()}-15`;
const people = [{ id: 'p1', displayName: 'Pessoa Fictícia', relationship: null, isActive: true, hasLogin: false, isMe: true, role: null }];

const eur: CurrencyReport = {
  currency: 'EUR',
  income: '1000.00',
  expenses: '300.00',
  grossExpenses: '340.00',
  net: '700.00',
  refunds: '40.00',
  expensesByCategory: [{ categoryId: 'c-groc', name: 'Supermercado', total: '200.00', gross: '240.00', refunds: '40.00' }],
};
const brl: CurrencyReport = {
  currency: 'BRL',
  income: '500.00',
  expenses: '90.00',
  grossExpenses: '90.00',
  net: '410.00',
  refunds: '0.00',
  expensesByCategory: [{ categoryId: 'c-lazer', name: 'Lazer', total: '90.00', gross: '90.00', refunds: '0.00' }],
};

function report(over: Partial<MonthlyReport> = {}): MonthlyReport {
  return {
    baseCurrency: 'EUR',
    ratesUsed: [],
    conversionPolicy: 'manual',
    byCurrency: [eur, brl],
    unconverted: [],
    income: '1000.00',
    expenses: '300.00',
    grossExpenses: '340.00',
    net: '700.00',
    expensesByCategory: [{ categoryId: 'c-groc', name: 'Supermercado', total: '200.00', gross: '240.00', refunds: '40.00' }],
    expensesByPerson: [
      { personId: 'p1', total: '150.00' },
      { personId: null, total: '150.00' },
    ],
    refunds: '40.00',
    dailyFlow: [],
    unconvertedCount: 0,
    ...over,
  };
}

const balances: BalanceReport = {
  baseCurrency: 'EUR',
  byCurrency: [
    { currency: 'EUR', balance: '5000.00' },
    { currency: 'BRL', balance: '1200.00' },
  ],
  accounts: [],
  unconvertedCount: 0,
  benefits: { byCurrency: [{ currency: 'EUR', balance: '180.00' }] },
  transferCandidateCount: 0,
};

function routes(extra: Record<string, { status?: number; body?: unknown }> = {}) {
  return {
    'GET /people': { body: people },
    // The filter lists answer too: a missing answer now shows as a failed list (WEB-08-12).
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    [`GET /finance/reports/monthly?month=${MONTH}`]: { body: report() },
    [`GET /finance/reports/balances?month=${MONTH}`]: { body: balances },
    ...extra,
  };
}

describe('relatório mensal: moedas e categorias', () => {
  it('cada moeda tem a sua secção e as suas categorias; nunca se somam euros e reais', async () => {
    mockApi(routes());
    renderWithClient(<ReportPage me={ME} />);

    const euros = (await screen.findByRole('heading', { level: 3, name: 'EUR' })).parentElement as HTMLElement;
    const reais = screen.getByRole('heading', { level: 3, name: 'BRL' }).parentElement as HTMLElement;
    expect(within(euros).getByText('Receitas')).toBeTruthy();
    expect(within(euros).getByRole('table', { name: 'Despesas por categoria em EUR' })).toBeTruthy();
    expect(within(reais).getByRole('table', { name: 'Despesas por categoria em BRL' })).toBeTruthy();
    expect(within(reais).queryByText('Supermercado')).toBeNull();
  });

  it('a tabela de categorias separa bruto, reembolsos e líquido', async () => {
    mockApi(routes());
    renderWithClient(<ReportPage me={ME} />);

    const table = await screen.findByRole('table', { name: 'Despesas por categoria em EUR' });
    const row = within(table).getByText('Supermercado').closest('tr') as HTMLElement;
    const cells = within(row)
      .getAllByRole('cell')
      .map((c) => c.textContent ?? '');
    expect(cells[0]).toBe('Supermercado');
    expect(cells[1]).toMatch(/240,00/);
    expect(cells[2]).toMatch(/40,00/);
    expect(cells[3]).toMatch(/200,00/);
  });

  it('sem movimentos numa moeda, diz isso em vez de mostrar zeros', async () => {
    mockApi(routes({ [`GET /finance/reports/monthly?month=${MONTH}`]: { body: report({ byCurrency: [] }) } }));
    renderWithClient(<ReportPage me={ME} />);

    expect(await screen.findByText('Sem movimentos neste mês.')).toBeTruthy();
  });

  it('movimentos sem valor na moeda base ficam de fora e o aviso diz que o total não é completo', async () => {
    mockApi(
      routes({
        [`GET /finance/reports/monthly?month=${MONTH}`]: {
          body: report({
            unconvertedCount: 2,
            unconverted: [{ currency: 'USD', income: '10.00', expenses: '25.00' }],
          }),
        },
      }),
    );
    renderWithClient(<ReportPage me={ME} />);

    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toMatch(/2 movimento\(s\) sem valor na moeda base ficaram de fora/);
    expect(warning.textContent).toMatch(/USD — receitas .*10,00.*despesas .*25,00/);
    expect(warning.textContent).toMatch(/Este total não é completo\./);
  });

  it('as conversões com taxa manual mostram a taxa com vírgula e a data no formato português', async () => {
    mockApi(
      routes({
        [`GET /finance/reports/monthly?month=${MONTH}`]: {
          body: report({
            ratesUsed: [
              { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.1650', referenceDate: '2026-03-05', source: 'Banco', movements: 2 },
            ],
          }),
        },
      }),
    );
    renderWithClient(<ReportPage me={ME} />);

    expect(await screen.findByText(/1 BRL = 0,165 EUR/)).toBeTruthy();
    expect(screen.getByText(/Conversões com taxas manuais \(manual\)/)).toBeTruthy();
  });

  it('os saldos vêm do servidor; os cartões alimentação ficam numa secção à parte', async () => {
    mockApi(routes());
    renderWithClient(<ReportPage me={ME} />);

    expect(await screen.findByRole('heading', { name: 'Saldos por moeda (até ao fim do mês)' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Cartões alimentação (não incluídos nos saldos acima)' })).toBeTruthy();
  });
});

describe('relatório mensal: pessoas', () => {
  it('a despesa sem titular aparece como conta partilhada, com o nome da pessoa quando existe', async () => {
    mockApi(routes());
    renderWithClient(<ReportPage me={ME} />);

    const section = (await screen.findByRole('heading', { name: 'Por pessoa (titular da conta)' })).closest('section') as HTMLElement;
    expect(within(section).getByText('Conta partilhada')).toBeTruthy();
    expect(within(section).getByText('Pessoa Fictícia')).toBeTruthy();
  });

  it('escolher uma pessoa pede o relatório dessa pessoa ao servidor', async () => {
    const calls = mockApi(
      routes({
        [`GET /finance/reports/monthly?month=${MONTH}&holderPersonId=p1`]: { body: report({ byCurrency: [eur] }) },
      }),
    );
    renderWithClient(<ReportPage me={ME} />);

    await screen.findByRole('heading', { level: 3, name: 'EUR' });
    fireEvent.change(screen.getByLabelText('Pessoa'), { target: { value: 'p1' } });
    await waitFor(() => expect(calls.some((c) => c.path.includes('holderPersonId=p1'))).toBe(true));
    expect(screen.queryByRole('heading', { level: 3, name: 'BRL' })).toBeNull();
  });
});

describe('relatório mensal: vistas por conta, categoria e moeda (issue #7)', () => {
  it('asks the server for the report of the chosen account, category and currency', async () => {
    const path = `/finance/reports/monthly?month=${MONTH}&accountId=a1&categoryId=c1&currency=BRL`;
    const calls = mockApi(
      routes({
        [`GET ${path}`]: { body: report({ byCurrency: [brl] }) },
        'GET /finance/accounts': {
          body: [{ id: 'a1', name: 'Conta Ficticia', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', status: 'ACTIVE' }],
        },
        'GET /finance/categories/flat': { body: [{ id: 'c1', name: 'Lazer', path: 'Lazer', type: 'EXPENSE', parentId: null }] },
      }),
    );
    renderWithClient(<ReportPage me={ME} />);

    await screen.findByRole('option', { name: 'Conta Ficticia' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: 'a1' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c1' } });
    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'BRL' } });

    await waitFor(() => expect(calls.some((c) => c.path === path)).toBe(true));
  });
});

describe('relatório mensal: falhas das listas dos filtros (WEB-08-12)', () => {
  it('shows why the account list is empty when it fails to load', async () => {
    mockApi({
      ...routes(),
      'GET /finance/accounts': { status: 500, body: { type: 'x', title: 'Contas indisponíveis fictícias.', status: 500 } },
    });
    renderWithClient(<ReportPage me={ME} />);

    expect(await screen.findByText('Contas indisponíveis fictícias.')).toBeTruthy();
  });

  it('shows why the category list is empty when it fails to load', async () => {
    mockApi({
      ...routes(),
      'GET /finance/categories/flat': { status: 500, body: { type: 'x', title: 'Categorias indisponíveis fictícias.', status: 500 } },
    });
    renderWithClient(<ReportPage me={ME} />);

    expect(await screen.findByText('Categorias indisponíveis fictícias.')).toBeTruthy();
  });
});
