import { describe, expect, it } from 'vitest';
import { occurrences } from './occurrences';
import {
  deadlineAlerts,
  monthlyTotals,
  noticeDeadline,
  paymentStatus,
  projectionRows,
  totalsByCurrency,
  withTerminalStatusFlags,
  type CalendarEvent,
} from './events';
import { formatIso, parseIso } from '../../../shared/dates';

const d = parseIso;
const dates = (input: Omit<Parameters<typeof occurrences>[0], 'from' | 'to'> & { from: string; to: string }) =>
  occurrences({ ...input, from: d(input.from), to: d(input.to) }).map(formatIso);

describe('occurrences', () => {
  it('clamps day 31 to short months and returns to the nominal day', () => {
    expect(dates({ start: d('2026-01-31'), repeat: 'MONTHLY', from: '2026-01-01', to: '2026-04-30' })).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('handles leap years for monthly and yearly series', () => {
    expect(dates({ start: d('2028-01-30'), repeat: 'MONTHLY', from: '2028-02-01', to: '2028-02-29' })).toEqual(['2028-02-29']);
    expect(dates({ start: d('2028-02-29'), repeat: 'ANNUAL', from: '2028-01-01', to: '2032-12-31' })).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('crosses the year, respects start, end and window, also far from the start', () => {
    expect(dates({ start: d('2026-11-15'), repeat: 'MONTHLY', from: '2026-12-01', to: '2027-02-28' })).toEqual([
      '2026-12-15',
      '2027-01-15',
      '2027-02-15',
    ]);
    expect(dates({ start: d('2000-01-03'), repeat: 'WEEKLY', from: '2026-11-23', to: '2026-12-06' })).toEqual(['2026-11-23', '2026-11-30']);
    expect(dates({ start: d('2000-03-10'), repeat: 'QUARTERLY', from: '2026-11-01', to: '2027-03-31' })).toEqual([
      '2026-12-10',
      '2027-03-10',
    ]);
    expect(dates({ start: d('2026-01-10'), repeat: 'MONTHLY', until: d('2026-02-10'), from: '2026-01-01', to: '2026-12-31' })).toHaveLength(
      2,
    );
    expect(dates({ start: d('2027-06-30'), repeat: null, from: '2027-01-01', to: '2027-12-31' })).toEqual(['2027-06-30']);
    expect(dates({ start: d('2027-06-30'), repeat: 'MONTHLY', from: '2027-01-01', to: '2027-05-31' })).toEqual([]);
  });
});

describe('paymentStatus', () => {
  const at = (paid: string, due = '2026-12-01') =>
    paymentStatus({ total: '100', paid, due: d(due), today: d('2026-11-26'), open: 'CONFIRMED' });

  it('only evidence pays; a past date only makes it overdue', () => {
    expect(at('0')).toEqual({ status: 'CONFIRMED', outstanding: '100.000000' });
    expect(at('40')).toEqual({ status: 'PARTIALLY_PAID', outstanding: '60.000000' });
    expect(at('100')).toEqual({ status: 'PAID', outstanding: '0.000000' });
    expect(at('0', '2026-11-25').status).toBe('OVERDUE');
    expect(at('40', '2026-11-25')).toEqual({ status: 'OVERDUE', outstanding: '60.000000' });
    expect(at('0', '2026-11-26').status).toBe('CONFIRMED'); // due today is not overdue
  });
});

describe('totals', () => {
  const event = (extra: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'x',
    source: 'BILL',
    date: '2026-12-01',
    title: 't',
    detail: null,
    status: 'CONFIRMED',
    direction: 'OUT',
    amount: '10',
    outstanding: '10',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    link: '/',
    ...extra,
  });

  it('never mixes currencies, double counts or counts what is settled', () => {
    expect(
      totalsByCurrency([
        event({}),
        event({ currency: 'BRL', outstanding: '500' }),
        event({ countsInTotal: false }),
        event({ status: 'PAID' }),
        event({ status: 'CANCELLED' }),
        event({ direction: 'IN' }),
        event({ amount: null, outstanding: null }),
      ]),
    ).toEqual([
      { currency: 'BRL', toPay: '500.000000', withoutAmount: 0 },
      { currency: 'EUR', toPay: '10.000000', withoutAmount: 1 },
    ]);
  });
});

describe('terminal statuses (ADR-0033)', () => {
  const event = (extra: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'x',
    source: 'MANUAL',
    date: '2026-12-28',
    title: 't',
    detail: null,
    status: 'FORECAST',
    direction: 'OUT',
    amount: '120',
    outstanding: '120',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    link: '/',
    ...extra,
  });

  it('a cancelled occurrence owes nothing and does not count in the total', () => {
    expect(withTerminalStatusFlags(event({ status: 'CANCELLED' }))).toMatchObject({
      countsInTotal: false,
      outstanding: '0.000000',
    });
  });

  it('a paid occurrence does not count in the total either', () => {
    expect(withTerminalStatusFlags(event({ status: 'PAID', outstanding: '0.000000' }))).toMatchObject({ countsInTotal: false });
  });

  it('open occurrences keep their flags and amounts', () => {
    expect(withTerminalStatusFlags(event({ status: 'OVERDUE' }))).toMatchObject({ countsInTotal: true, outstanding: '120' });
    expect(withTerminalStatusFlags(event({ status: 'INFO', amount: null, outstanding: null, countsInTotal: false }))).toMatchObject({
      countsInTotal: false,
      outstanding: null,
    });
  });

  it('normalising the flags leaves the totals unchanged', () => {
    const list = [
      event({}),
      event({ status: 'CANCELLED' }),
      event({ status: 'PAID', outstanding: '0.000000' }),
      event({ status: 'OVERDUE', amount: null, outstanding: null }),
    ];
    expect(totalsByCurrency(list.map(withTerminalStatusFlags))).toEqual(totalsByCurrency(list));
  });
});

describe('noticeDeadline', () => {
  it('counts the notice back from the lock-in end, and names that reference', () => {
    expect(noticeDeadline({ lockInUntil: d('2027-03-31'), endDate: d('2028-01-01'), noticePeriodDays: 30 })).toEqual({
      reference: d('2027-03-31'),
      basis: 'LOCK_IN',
      date: d('2027-03-01'),
    });
  });

  it('falls back to the contract end when there is no lock-in', () => {
    expect(noticeDeadline({ lockInUntil: null, endDate: d('2027-12-31'), noticePeriodDays: 60 })).toEqual({
      reference: d('2027-12-31'),
      basis: 'END',
      date: d('2027-11-01'),
    });
  });

  it('invents nothing: no notice period, or no reference date, means no deadline', () => {
    expect(noticeDeadline({ lockInUntil: d('2027-03-31'), endDate: null, noticePeriodDays: null })).toBeNull();
    expect(noticeDeadline({ lockInUntil: null, endDate: null, noticePeriodDays: 30 })).toBeNull();
  });

  it('crosses the year and handles a zero-day notice', () => {
    expect(noticeDeadline({ lockInUntil: d('2027-01-10'), endDate: null, noticePeriodDays: 15 })?.date).toEqual(d('2026-12-26'));
    expect(noticeDeadline({ lockInUntil: null, endDate: d('2028-02-29'), noticePeriodDays: 0 })?.date).toEqual(d('2028-02-29'));
  });
});

describe('deadlineAlerts', () => {
  const base = (extra: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'x',
    source: 'BILL',
    date: '2026-11-28',
    title: 't',
    detail: null,
    status: 'CONFIRMED',
    direction: 'OUT',
    amount: '10',
    outstanding: '10',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    link: '/',
    ...extra,
  });

  it('alerts overdue and due-soon money, with days left, and nothing else', () => {
    const alerts = deadlineAlerts(
      [
        base({ id: 'overdue', date: '2026-11-20', status: 'OVERDUE' }),
        base({ id: 'soon', date: '2026-11-28' }),
        base({ id: 'far', date: '2026-12-20' }),
        base({ id: 'paid', date: '2026-11-27', status: 'PAID', countsInTotal: false, outstanding: '0' }),
        base({ id: 'info', date: '2026-11-27', direction: 'NONE', status: 'INFO', countsInTotal: false, outstanding: null }),
        base({ id: 'income', date: '2026-11-27', direction: 'IN' }),
        base({ id: 'benefit', date: '2026-11-27', paidWithBenefit: true }),
        base({ id: 'partial', date: '2026-11-30', status: 'PARTIALLY_PAID', outstanding: '4' }),
        base({ id: 'inside-card', date: '2026-11-27', countsInTotal: false }),
      ],
      '2026-11-26',
      7,
    );
    expect(alerts.map((a) => [a.id, a.daysLeft])).toEqual([
      ['overdue', -6],
      ['soon', 2],
      ['partial', 4],
    ]);
    expect(alerts[0]).toMatchObject({ status: 'OVERDUE', outstanding: '10', currency: 'EUR' });
  });

  it('keeps money with no known figure visible: a deadline is still a deadline', () => {
    const [alert] = deadlineAlerts(
      [base({ id: 'no-amount', amount: null, outstanding: null, currency: null, date: '2026-11-27' })],
      '2026-11-26',
      7,
    );
    expect(alert).toMatchObject({ id: 'no-amount', outstanding: null, currency: null, daysLeft: 1 });
  });

  it('respects the look-ahead and counts days across month and year ends', () => {
    expect(deadlineAlerts([base({ date: '2027-01-02' })], '2026-12-31', 2)).toHaveLength(1);
    expect(deadlineAlerts([base({ date: '2027-01-03' })], '2026-12-31', 2)).toHaveLength(0);
    expect(deadlineAlerts([base({ date: '2027-01-02' })], '2026-12-31', 2)[0]?.daysLeft).toBe(2);
  });
});

describe('projection rows (issue #2)', () => {
  const line = (extra: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'p',
    source: 'RECURRING',
    date: '2026-11-05',
    title: 'Sintetico',
    detail: null,
    status: 'CONFIRMED',
    direction: 'OUT',
    amount: '10.00',
    outstanding: '10.00',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    accountId: null,
    categoryId: null,
    contractId: null,
    link: '/recorrencias',
    ...extra,
  });

  it('keeps each category and contract on its own row, and never mixes currencies', () => {
    const rows = projectionRows([
      line({ id: 'a', categoryId: 'cat-1', contractId: 'ctr-1' }),
      line({ id: 'b', categoryId: 'cat-1', contractId: 'ctr-1', amount: '5.00', outstanding: '5.00' }),
      line({ id: 'c', categoryId: 'cat-2', contractId: null }),
      line({ id: 'd', currency: 'BRL', categoryId: 'cat-1', contractId: 'ctr-1', amount: '99.00', outstanding: '99.00' }),
    ]);

    expect(rows).toHaveLength(3);
    const eurCat1 = rows.find((r) => r.currency === 'EUR' && r.categoryId === 'cat-1');
    expect(eurCat1).toMatchObject({ contractId: 'ctr-1', planned: '15.000000', committed: '15.000000', realized: '0.000000' });
    expect(rows.find((r) => r.categoryId === 'cat-2')).toMatchObject({ contractId: null, planned: '10.000000' });
    expect(rows.find((r) => r.currency === 'BRL')).toMatchObject({ planned: '99.000000' });
  });

  it('a paid line is still shown as realized, not dropped from the projection (senior review FIN-29)', () => {
    const [row] = projectionRows([withTerminalStatusFlags(line({ status: 'PAID', outstanding: '0.000000' }))]);
    expect(row).toMatchObject({ planned: '10.000000', realized: '10.000000', committed: '0.000000' });
  });

  it('a partly paid line splits into what was paid (realized) and what is still owed (committed)', () => {
    const [row] = projectionRows([withTerminalStatusFlags(line({ status: 'PARTIALLY_PAID', amount: '100.00', outstanding: '60.00' }))]);
    expect(row).toMatchObject({ planned: '100.000000', realized: '40.000000', committed: '60.000000' });
  });

  it('counts a still-to-pay line without a figure, and never invents a zero for it', () => {
    const [row] = projectionRows([line({ outstanding: null, amount: null, status: 'FORECAST' })]);
    expect(row).toMatchObject({ withoutAmount: 1, forecastCount: 1, committed: '0.000000', planned: '0.000000' });
  });

  it('leaves out information lines, cancelled lines and lines that do not count in the total', () => {
    expect(
      projectionRows([line({ status: 'INFO' }), line({ status: 'CANCELLED' }), line({ countsInTotal: false }), line({ direction: 'IN' })]),
    ).toEqual([]);
  });
});

describe('monthly totals: incoming, outgoing and net (issue #533)', () => {
  const line = (extra: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'm',
    source: 'RECURRING',
    date: '2027-01-05',
    title: 'Sintetico',
    detail: null,
    status: 'FORECAST',
    direction: 'OUT',
    amount: '10.00',
    outstanding: '10.00',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    accountId: null,
    categoryId: null,
    contractId: null,
    link: '/calendario',
    ...extra,
  });

  it('nets expected income against expected outgoing money, per month and currency', () => {
    const totals = monthlyTotals([
      line({ id: 'in-1', direction: 'IN', amount: '2000.00', outstanding: '2000.00' }),
      line({ id: 'out-1', amount: '750.50', outstanding: '750.50' }),
      line({ id: 'out-2', amount: '100.00', outstanding: '100.00', status: 'PAID' }),
      line({ id: 'brl', currency: 'BRL', direction: 'IN', amount: '5000.00', outstanding: '5000.00' }),
    ]);

    expect(totals).toEqual([
      { month: '2027-01', currency: 'BRL', incoming: '5000.000000', incomingWithoutAmount: 0, outgoing: '0.000000', net: '5000.000000' },
      { month: '2027-01', currency: 'EUR', incoming: '2000.000000', incomingWithoutAmount: 0, outgoing: '850.500000', net: '1149.500000' },
    ]);
  });

  it('counts an income line without a figure, and never adds it as zero to the net', () => {
    const [total] = monthlyTotals([
      line({ id: 'in-1', direction: 'IN', amount: null, outstanding: null, status: 'FORECAST' }),
      line({ id: 'in-2', direction: 'IN', amount: '300.00', outstanding: '300.00' }),
    ]);
    expect(total).toMatchObject({ incoming: '300.000000', incomingWithoutAmount: 1, outgoing: '0.000000', net: '300.000000' });
  });

  it('leaves out information, cancelled, non-counting and no-direction lines', () => {
    expect(
      monthlyTotals([
        line({ id: 'a', direction: 'IN', status: 'INFO' }),
        line({ id: 'b', direction: 'IN', status: 'CANCELLED' }),
        line({ id: 'c', direction: 'IN', countsInTotal: false }),
        line({ id: 'd', direction: 'NONE', amount: null }),
      ]),
    ).toEqual([]);
  });

  it('a paid outgoing line still counts in the month outgoing total, as before the terminal flags (FIN-29)', () => {
    const [total] = monthlyTotals([
      withTerminalStatusFlags(line({ direction: 'OUT', status: 'PAID', amount: '750.00', outstanding: '0.000000' })),
    ]);
    expect(total).toMatchObject({ outgoing: '750.000000' });
  });
});
