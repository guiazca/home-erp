// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AnnualReportPage } from './AnnualReportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { todayIso } from '../../../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const YEAR = todayIso().slice(0, 4);
const PATH = `/finance/reports/annual?year=${YEAR}`;

const reportBody = (overrides: Record<string, unknown> = {}) => ({
  baseCurrency: 'EUR',
  year: Number(YEAR),
  income: '100.000000',
  grossExpenses: '60.000000',
  refunds: '0.000000',
  expenses: '60.000000',
  net: '40.000000',
  unconvertedCount: 0,
  unconverted: [],
  ratesUsed: [],
  conversionPolicy: 'taxa manual do dia',
  byCurrency: [
    {
      currency: 'EUR',
      income: '100.000000',
      grossExpenses: '60.000000',
      refunds: '0.000000',
      expenses: '60.000000',
      net: '40.000000',
      months: [],
    },
  ],
  months: [],
  ...overrides,
});

describe('AnnualReportPage: the summary and its warnings', () => {
  it('shows the previous year beside the totals when the server has it', async () => {
    mockApi({
      [`GET ${PATH}`]: {
        body: reportBody({
          byCurrency: [
            {
              currency: 'EUR',
              income: '100.000000',
              grossExpenses: '60.000000',
              refunds: '0.000000',
              expenses: '60.000000',
              net: '40.000000',
              previousYear: { income: '90.000000', expenses: '50.000000' },
              months: [],
            },
          ],
        }),
      },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect((await screen.findAllByText(/Ano anterior:/)).length).toBe(2);
  });

  it('says that the empty year has no movements', async () => {
    mockApi({
      [`GET ${PATH}`]: { body: reportBody({ byCurrency: [] }) },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect(await screen.findByText('Sem movimentos neste ano.')).toBeTruthy();
  });

  it('warns that the base total is incomplete when a movement has no valid rate', async () => {
    mockApi({
      [`GET ${PATH}`]: {
        body: reportBody({
          unconvertedCount: 1,
          unconverted: [{ currency: 'USD', income: '10.000000', expenses: '5.000000' }],
        }),
      },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect(await screen.findByText(/1 movimento\(s\) sem taxa de câmbio válida/)).toBeTruthy();
    expect(screen.getByText(/USD — receitas/)).toBeTruthy();
    expect(screen.getByText(/Este total não é completo\./)).toBeTruthy();
  });

  it('lists each manual rate used for the base conversion', async () => {
    mockApi({
      [`GET ${PATH}`]: {
        body: reportBody({
          ratesUsed: [
            { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.170000', referenceDate: `${YEAR}-06-30`, source: 'manual', movements: 2 },
          ],
        }),
      },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect(await screen.findByText(/1 BRL = /)).toBeTruthy();
    expect(screen.getByText(/fonte: manual; 2 movimento\(s\)/)).toBeTruthy();
    expect(screen.getByText('Conversões com taxas manuais (taxa manual do dia):')).toBeTruthy();
  });

  // FIN-059: what the person wrote as the source is shown as written, as in the monthly report.
  it('shows a source the person typed as typed', async () => {
    mockApi({
      [`GET ${PATH}`]: {
        body: reportBody({
          ratesUsed: [
            {
              fromCurrency: 'BRL',
              toCurrency: 'EUR',
              rate: '0.170000',
              referenceDate: `${YEAR}-06-30`,
              source: 'Banco Fictício, balcão',
              movements: 1,
            },
          ],
        }),
      },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect(await screen.findByText(/fonte: Banco Fictício, balcão; 1 movimento\(s\)/)).toBeTruthy();
  });

  it('shows the load error when the report cannot be fetched', async () => {
    mockApi({
      [`GET ${PATH}`]: { status: 500, body: { title: 'Falha interna', status: 500 } },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    expect(await screen.findByText('Não foi possível carregar o relatório.')).toBeTruthy();
  });
});

describe('AnnualReportPage: filters sent to the server', () => {
  it('asks for the chosen account and category as well as the year', async () => {
    const path = `/finance/reports/annual?year=${YEAR}&accountId=a1&categoryId=k1`;
    const calls = mockApi({
      [`GET ${PATH}`]: { body: reportBody() },
      [`GET ${path}`]: { body: reportBody() },
      'GET /finance/accounts': {
        body: [{ id: 'a1', name: 'Conta Ficticia', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' }],
      },
      'GET /finance/categories/flat': { body: [{ id: 'k1', name: 'Compras', type: 'EXPENSE', parentId: 'p', path: 'Casa / Compras' }] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    await screen.findByRole('option', { name: 'Conta Ficticia' });
    await screen.findByRole('option', { name: 'Casa / Compras' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: 'a1' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'k1' } });

    await waitFor(() => expect(calls.some((c) => c.path === path)).toBe(true));
  });

  it('points the CSV download at the same filtered view', async () => {
    mockApi({
      [`GET ${PATH}`]: { body: reportBody() },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    const link = await screen.findByRole('link', { name: /CSV/ });
    expect(link.getAttribute('href')).toBe(`/api/v1/finance/reports/export/annual?year=${YEAR}`);
  });
});
