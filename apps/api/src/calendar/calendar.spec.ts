import { describe, expect, it } from 'vitest';
import { occurrences } from './occurrences';
import { noticeDeadline, paymentStatus, totalsByCurrency, withTerminalStatusFlags, type CalendarEvent } from './events';
import { formatIso, parseIso } from '../shared/dates';

const d = parseIso;
const dates = (input: Omit<Parameters<typeof occurrences>[0], 'from' | 'to'> & { from: string; to: string }) =>
  occurrences({ ...input, from: d(input.from), to: d(input.to) }).map(formatIso);

describe('occurrences', () => {
  it('clamps day 31 to short months and returns to the nominal day', () => {
    expect(dates({ start: d('2026-01-31'), repeat: 'MONTHLY', from: '2026-01-01', to: '2026-04-30' })).toEqual([
      '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30',
    ]);
  });

  it('handles leap years for monthly and yearly series', () => {
    expect(dates({ start: d('2028-01-30'), repeat: 'MONTHLY', from: '2028-02-01', to: '2028-02-29' })).toEqual(['2028-02-29']);
    expect(dates({ start: d('2028-02-29'), repeat: 'ANNUAL', from: '2028-01-01', to: '2032-12-31' })).toEqual([
      '2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29',
    ]);
  });

  it('crosses the year, respects start, end and window, also far from the start', () => {
    expect(dates({ start: d('2026-11-15'), repeat: 'MONTHLY', from: '2026-12-01', to: '2027-02-28' })).toEqual([
      '2026-12-15', '2027-01-15', '2027-02-15',
    ]);
    expect(dates({ start: d('2000-01-03'), repeat: 'WEEKLY', from: '2026-11-23', to: '2026-12-06' })).toEqual([
      '2026-11-23', '2026-11-30',
    ]);
    expect(dates({ start: d('2000-03-10'), repeat: 'QUARTERLY', from: '2026-11-01', to: '2027-03-31' })).toEqual([
      '2026-12-10', '2027-03-10',
    ]);
    expect(dates({ start: d('2026-01-10'), repeat: 'MONTHLY', until: d('2026-02-10'), from: '2026-01-01', to: '2026-12-31' })).toHaveLength(2);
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
    id: 'x', source: 'BILL', date: '2026-12-01', title: 't', detail: null, status: 'CONFIRMED', direction: 'OUT',
    amount: '10', outstanding: '10', currency: 'EUR', countsInTotal: true, personId: null, link: '/', ...extra,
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
    id: 'x', source: 'MANUAL', date: '2026-12-28', title: 't', detail: null, status: 'FORECAST', direction: 'OUT',
    amount: '120', outstanding: '120', currency: 'EUR', countsInTotal: true, personId: null, link: '/', ...extra,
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
      reference: d('2027-03-31'), basis: 'LOCK_IN', date: d('2027-03-01'),
    });
  });

  it('falls back to the contract end when there is no lock-in', () => {
    expect(noticeDeadline({ lockInUntil: null, endDate: d('2027-12-31'), noticePeriodDays: 60 })).toEqual({
      reference: d('2027-12-31'), basis: 'END', date: d('2027-11-01'),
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
