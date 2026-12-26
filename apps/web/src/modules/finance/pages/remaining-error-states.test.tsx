// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { AnnualReportPage } from './AnnualReportPage';
import { CalendarPage } from './CalendarPage';
import { MatchCharge } from './CalendarEventDetail';
import { ImportPage } from './ImportPage';
import { ReportPage } from './ReportPage';
import { UsersSettingsPage } from '../../../platform/pages/UsersSettingsPage';
import type { CalendarEvent } from '../../../lib/calendar';
import { currentMonth } from '../../../lib/format';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

const MONTH = currentMonth();
const YEAR = new Date().getFullYear();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A failed read must never be presented as «there is nothing» (UI-004). Synthetic data only. */
const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };
const empty = { body: [] };
const emptyPage = { body: { items: [], nextCursor: null } };

const render = (page: ReactElement) => renderWithClient(page);
const alertsText = () =>
  screen
    .getAllByRole('alert')
    .map((a) => a.textContent)
    .join(' ');

const MONTHLY = {
  baseCurrency: 'EUR',
  ratesUsed: [],
  conversionPolicy: '',
  byCurrency: [],
  unconverted: [],
  income: '0.00',
  expenses: '0.00',
  grossExpenses: '0.00',
  net: '0.00',
  expensesByCategory: [],
  expensesByPerson: [],
  refunds: '0.00',
  dailyFlow: [],
  unconvertedCount: 0,
};

describe('report screen (UI-004)', () => {
  it('a failed balances read is said, not left out in silence', async () => {
    mockApi({
      [`GET /finance/reports/monthly?month=${MONTH}-15`]: { body: MONTHLY },
      [`GET /finance/reports/balances?month=${MONTH}-15`]: FAILED,
      'GET /people': empty,
    });
    render(<ReportPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
  });

  it('a failed people list is said next to the holder selector', async () => {
    mockApi({
      [`GET /finance/reports/monthly?month=${MONTH}-15`]: { body: MONTHLY },
      [`GET /finance/reports/balances?month=${MONTH}-15`]: {
        body: { baseCurrency: 'EUR', byCurrency: [], accounts: [], unconvertedCount: 0, transferCandidateCount: 0 },
      },
      'GET /people': FAILED,
    });
    render(<ReportPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('Não foi possível carregar as pessoas.'));
  });
});

describe('annual report (UI-004)', () => {
  it('a failed report is an error, not «Sem movimentos neste ano»', async () => {
    mockApi({ [`GET /finance/reports/annual?year=${YEAR}`]: FAILED });
    render(<AnnualReportPage me={ME} />);
    await waitFor(() => expect(screen.getByText('Não foi possível carregar o relatório.')).toBeTruthy());
    expect(screen.queryByText('Sem movimentos neste ano.')).toBeNull();
  });
});

const charge: CalendarEvent = {
  id: 'e1',
  source: 'RECURRING',
  date: '2026-12-02',
  title: 'Cobrança sintética',
  detail: null,
  status: 'PENDING',
  direction: 'OUT',
  amount: '10.00',
  outstanding: '10.00',
  currency: 'EUR',
  countsInTotal: true,
  personId: null,
  link: '',
  expectedChargeId: 'ch1',
};

describe('calendar: marking a charge as paid (UI-004)', () => {
  it('a failed list of recent movements is said, not an empty choice', async () => {
    mockApi({ 'GET /finance/transactions?limit=200': FAILED });
    render(<MatchCharge me={ME} event={charge} onDone={() => undefined} />);
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
  });

  it('the calendar itself still says when its month fails', async () => {
    // Every calendar request fails; the month's read is one of them.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(FAILED.body), { status: 500 }))),
    );
    render(<CalendarPage me={ME} />);
    // The alert must be inside the month's own section, not one of the other sections that fail too.
    await waitFor(() => {
      const month = document.querySelector<HTMLElement>('section[aria-labelledby="month-title"]');
      expect(month?.querySelector('[role="alert"]')?.textContent).toContain('Falha fictícia do servidor.');
    });
  });
});

describe('import screen (UI-004)', () => {
  it.each([
    ['GET /finance/accounts', 'as contas'],
    ['GET /finance/categories/flat', 'as categorias'],
    ['GET /finance/imports', 'as importações anteriores'],
    ['GET /finance/cards', 'os cartões'],
  ])('says so when %s fails', async (route, label) => {
    mockApi({
      'GET /finance/accounts': empty,
      'GET /finance/categories/flat': empty,
      'GET /finance/imports': emptyPage,
      'GET /finance/cards': empty,
      [route]: FAILED,
    });
    render(<ImportPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain(`Não foi possível carregar ${label}.`));
  });
});

describe('users settings (UI-004)', () => {
  it('a failed read is said, not a blank screen', async () => {
    mockApi({ 'GET /instance': FAILED });
    render(<UsersSettingsPage me={ME} />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });
});
