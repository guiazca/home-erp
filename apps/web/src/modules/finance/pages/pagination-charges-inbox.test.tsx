// @vitest-environment jsdom
/**
 * DE-12: discarded charges, the financial inbox and the movement selector of the
 * calendar must reach every row, not only the first page. Real components, fake
 * HTTP server: assertions are on what the screen shows or on the requests sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { InboxPage } from './InboxPage';
import { MatchCharge } from './CalendarEventDetail';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';
import type { CalendarEvent } from '../../../lib/calendar';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const paths = (calls: FetchCall[]) => calls.filter((c) => c.method === 'GET').map((c) => c.path);

const baseRecurring = {
  'GET /finance/accounts': { body: [] },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/contracts': { body: [] },
  'GET /people': { body: [] },
};

const rule = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  name: 'Internet Ficticia',
  expectedAmount: '39.900000',
  isVariable: false,
  currency: 'EUR',
  frequency: 'MONTHLY',
  dayOfMonth: 5,
  categoryId: null,
  accountId: null,
  contractId: null,
  responsiblePersonId: null,
  startDate: '2026-01-05',
  toleranceDays: 5,
  variancePercent: '10',
  isActive: true,
  category: null,
  account: null,
  nextCharges: [],
  dismissedCount: 0,
  ...over,
});

const discarded = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => ({ id: `d${from + i}`, dueDate: '2020-01-01', reason: `motivo ${from + i}` }));

describe('DE-12: cobranças descartadas além da primeira página', () => {
  it('abre a regra e percorre as descartadas com "Carregar mais"', async () => {
    const calls = mockApi({
      ...baseRecurring,
      'GET /finance/recurring': { body: [rule({ dismissedCount: 120 })] },
      'GET /finance/recurring/r1/dismissed-charges?limit=50': { body: { items: discarded(0, 50), nextCursor: 'd49' } },
      'GET /finance/recurring/r1/dismissed-charges?limit=50&cursor=d49': { body: { items: discarded(50, 100), nextCursor: 'd99' } },
    });
    renderWithClient(<RecurringPage me={ME} />);

    const summary = await screen.findByText('Cobranças descartadas (120)');
    const details = summary.closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));

    expect(await screen.findByText(/motivo 0$/)).toBeTruthy();
    expect(screen.queryByText(/motivo 60$/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText(/motivo 60$/)).toBeTruthy();
    expect(paths(calls)).toContain('/finance/recurring/r1/dismissed-charges?limit=50&cursor=d49');
  });

  it('não pede as descartadas enquanto a secção está fechada', async () => {
    const calls = mockApi({
      ...baseRecurring,
      'GET /finance/recurring': { body: [rule({ dismissedCount: 3 })] },
    });
    renderWithClient(<RecurringPage me={ME} />);
    await screen.findByText('Cobranças descartadas (3)');
    expect(paths(calls).some((p) => p.includes('/dismissed-charges'))).toBe(false);
  });

  it('diz quando a lista de próximos vencimentos mostra só uma parte', async () => {
    const charge = (i: number) => ({
      id: `c${i}`,
      dueDate: `2026-12-${String(i + 1).padStart(2, '0')}`,
      expectedAmount: '10.000000',
      status: 'EXPECTED',
    });
    const rules = Array.from({ length: 4 }, (_, r) =>
      rule({ id: `r${r}`, name: `Recorrência ${r}`, nextCharges: [charge(r * 3), charge(r * 3 + 1), charge(r * 3 + 2)] }),
    );
    mockApi({ ...baseRecurring, 'GET /finance/recurring': { body: rules } });
    renderWithClient(<RecurringPage me={ME} />);

    expect(await screen.findByText('Mostram-se só os 10 vencimentos mais próximos.')).toBeTruthy();
  });
});

describe('DE-12: fila de pendências além da primeira página', () => {
  const pendencia = (id: string, title: string) => ({
    id,
    kind: 'UNCATEGORIZED',
    severity: 'LOW',
    title,
    description: null,
    financialImpact: null,
    currency: null,
    status: 'OPEN',
    snoozedUntil: null,
    createdAt: '2026-03-10T12:00:00Z',
    subject: null,
    evidence: null,
  });

  it('mostra a página seguinte da fila e não a trunca em silêncio', async () => {
    const calls = mockApi({
      'GET /finance/inbox': { body: { items: [pendencia('i1', 'Pendência primeira')], nextCursor: 'i1' } },
      'GET /finance/inbox?cursor=i1': { body: { items: [pendencia('i2', 'Pendência segunda')], nextCursor: null } },
    });
    renderWithClient(<InboxPage me={ME} />);

    expect(await screen.findByText('Pendência primeira')).toBeTruthy();
    expect(screen.queryByText('Pendência segunda')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Pendência segunda')).toBeTruthy();
    expect(screen.getByText('Pendência primeira')).toBeTruthy();
    expect(paths(calls)).toContain('/finance/inbox?cursor=i1');
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });
});

describe('DE-12: seletor de movimento para ligar a uma cobrança', () => {
  const event: CalendarEvent = {
    id: 'e1',
    source: 'RECURRING',
    date: '2026-11-05',
    title: 'Internet Ficticia',
    detail: null,
    status: 'EXPECTED',
    direction: 'OUT',
    amount: '39.900000',
    outstanding: null,
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    link: '',
    expectedChargeId: 'c1',
  };
  const movimento = (id: string, description: string, date: string) => ({
    id,
    kind: 'EXPENSE',
    description,
    date,
    amount: '39.900000',
    currency: 'EUR',
    reversalOfId: null,
  });

  it('chega a movimentos mais antigos do que os 200 mais recentes', async () => {
    const recent = Array.from({ length: 200 }, (_, i) => ({ ...movimento(`t${i}`, `Compra ${i}`, '2026-11-20'), currency: 'USD' }));
    const calls = mockApi({
      'GET /finance/transactions?limit=200': { body: { items: recent, nextCursor: 't199' } },
      'GET /finance/transactions?limit=200&cursor=t199': {
        body: { items: [movimento('antigo', 'Internet de janeiro', '2026-01-05')], nextCursor: null },
      },
    });
    renderWithClient(<MatchCharge me={ME} event={event} onDone={() => {}} />);

    await screen.findByRole('option', { name: 'Escolher…' });
    expect(screen.queryByRole('option', { name: /Internet de janeiro/ })).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: 'Mais movimentos' }));

    expect(await screen.findByRole('option', { name: /Internet de janeiro/ })).toBeTruthy();
    expect(paths(calls)).toContain('/finance/transactions?limit=200&cursor=t199');
  });
});
