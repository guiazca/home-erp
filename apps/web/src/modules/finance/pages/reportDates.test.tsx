// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { AnnualReportPage } from './AnnualReportPage';
import { RatesPage } from './RatesPage';
import { ReportPage } from './ReportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { currentMonth, todayIso } from '../../../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RATE = { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.1650', referenceDate: '2026-03-05', source: 'Banco', movements: 2 };
const baseReport = {
  baseCurrency: 'EUR',
  ratesUsed: [RATE],
  conversionPolicy: 'manual',
  byCurrency: [],
  unconverted: [],
  income: '0.00',
  expenses: '0.00',
  grossExpenses: '0.00',
  refunds: '0.00',
  net: '0.00',
  expensesByCategory: [],
  expensesByPerson: [],
  dailyFlow: [{ date: '2026-03-07', income: '0.00', expenses: '1.00', cumulativeNet: '-1.00' }],
  unconvertedCount: 0,
};

describe('report and rate presentation (UI-020, part)', () => {
  it('shows ISO dates and decimal rates in the Portuguese format on the monthly report', async () => {
    mockApi({
      [`GET /finance/reports/monthly?month=${currentMonth()}-15`]: { body: baseReport },
      [`GET /finance/reports/balances?month=${currentMonth()}-15`]: {
        body: { baseCurrency: 'EUR', byCurrency: [], accounts: [], unconvertedCount: 0, transferCandidateCount: 0 },
      },
    });
    renderWithClient(<ReportPage me={ME} />);
    expect(await screen.findByText(/1 BRL = 0,165 EUR/)).toBeTruthy();
    expect(screen.queryByText(/2026-03-05/)).toBeNull();
    expect(screen.queryByText('2026-03-07')).toBeNull();
    expect(screen.getByText(/05\/03\/2026|5 de mar|05 de mar/i)).toBeTruthy();
  });

  it('shows ISO dates and decimal rates in the Portuguese format on the annual report', async () => {
    const year = Number(todayIso().slice(0, 4));
    mockApi({ [`GET /finance/reports/annual?year=${year}`]: { body: { ...baseReport, year, expensesByCategory: [] } } });
    renderWithClient(<AnnualReportPage me={ME} />);
    expect(await screen.findByText(/1 BRL = 0,165 EUR/)).toBeTruthy();
    expect(screen.queryByText(/2026-03-05/)).toBeNull();
  });

  it('shows ISO dates and decimal rates in the Portuguese format on the rates page', async () => {
    mockApi({
      'GET /finance/exchange-rates': {
        body: { items: [{ id: 'r1', ...RATE, note: null, createdAt: '2026-03-05T10:00:00Z' }], nextCursor: null },
      },
    });
    renderWithClient(<RatesPage me={ME} />);
    expect(await screen.findByText('0,165')).toBeTruthy();
    expect(screen.queryByText('2026-03-05')).toBeNull();
  });
});
