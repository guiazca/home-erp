import { describe, expect, it } from 'vitest';
import { civilDate, formatIso } from '../../../shared/dates';
import type { CalendarEvent } from '../calendar/events';
import { financeAlertDrafts } from './finance-alert-drafts';

const TODAY = civilDate(2027, 1, 10);
const on = (days: number) => formatIso(new Date(TODAY.getTime() + days * 86_400_000));

function event(over: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'bill:b1',
    source: 'BILL',
    date: on(0),
    title: 'Luz',
    detail: null,
    status: 'CONFIRMED',
    direction: 'OUT',
    amount: '40.00',
    outstanding: '40.00',
    currency: 'EUR',
    countsInTotal: true,
    personId: null,
    link: '/contas',
    ...over,
  };
}

const run = (events: CalendarEvent[], reviews: Array<{ id: string; title: string }> = []) =>
  financeAlertDrafts({ events, contractNames: new Map([['c1', 'Fibra']]), cardNames: new Map([['s1', 'Visa']]), reviews, today: TODAY });

const kinds = (events: CalendarEvent[]) => run(events).map((d) => d.kind);

describe('bills: warned three days before and on the day', () => {
  it.each([
    [4, false],
    [3, true],
    [1, true],
    [0, true],
    [-1, false],
  ])('a bill %i days away is warned: %s', (days, warned) => {
    expect(kinds([event({ date: on(days) })]).includes('BILL_DUE')).toBe(warned);
  });

  it('the key changes stage on the day: 3 before, then 0', () => {
    expect(run([event({ date: on(2) })])[0]?.key).toBe(`bill:bill:b1:${on(2)}:3`);
    expect(run([event({ date: on(0) })])[0]?.key).toBe(`bill:bill:b1:${on(0)}:0`);
  });

  it('a paid bill, or one paid from a benefit card, is not warned', () => {
    expect(kinds([event({ status: 'PAID' })])).toEqual([]);
    expect(kinds([event({ paidWithBenefit: true })])).toEqual([]);
  });

  it('income and information are not bills', () => {
    expect(kinds([event({ direction: 'IN' })])).toEqual([]);
    expect(kinds([event({ countsInTotal: false })])).toEqual([]);
  });

  it('the amount still due travels with the alert, with its currency', () => {
    const [draft] = run([event({ outstanding: '12.50' })]);
    expect(draft?.params).toEqual({ name: 'Luz', date: on(0), amount: '12.50', currency: 'EUR' });
  });
});

describe('card statements: the card, never the sentence of the calendar', () => {
  const statement = (over: Partial<CalendarEvent> = {}) =>
    event({ id: 'statement:s1', source: 'CARD_STATEMENT', title: 'Fatura do cartão Visa', link: '/cartoes', ...over });

  it('a statement that is due carries the card name, so each person reads it in their language', () => {
    expect(run([statement({ date: on(2) })])[0]).toMatchObject({
      kind: 'BILL_DUE',
      params: { card: 'Visa', date: on(2), amount: '40.00', currency: 'EUR' },
    });
    expect(run([statement({ date: on(2) })])[0]?.params).not.toHaveProperty('name');
  });

  it('a late statement carries the card name too', () => {
    const [draft] = run([statement({ status: 'OVERDUE', date: on(-10) })]);
    expect(draft).toMatchObject({ kind: 'PAYMENT_NOT_RECORDED', params: { card: 'Visa', date: on(-10) } });
  });

  it('a statement whose card cannot be read is left out', () => {
    expect(kinds([statement({ id: 'statement:other' })])).toEqual([]);
  });
});

describe('late payments: five days of grace, ninety days of memory', () => {
  const late = (days: number, over: Partial<CalendarEvent> = {}) => event({ id: 'bill:late', status: 'OVERDUE', date: on(-days), ...over });

  it.each([
    [5, false],
    [6, true],
    [90, true],
    [91, false],
  ])('%i days late: listed %s', (days, listed) => {
    expect(kinds([late(days)]).includes('PAYMENT_NOT_RECORDED')).toBe(listed);
  });

  it('a recurring charge is left to its own review item, with its own tolerance', () => {
    expect(kinds([late(10, { source: 'RECURRING' })])).toEqual([]);
  });
});

describe('contracts: notice, end, lock-in and promotion', () => {
  const contract = (part: string, days: number) =>
    event({
      id: `contract:c1:${part}`,
      source: 'CONTRACT',
      direction: 'NONE',
      date: on(days),
      countsInTotal: false,
      status: 'INFO',
      contractId: 'c1',
    });

  it.each([
    [31, undefined],
    [30, 30],
    [8, 30],
    [7, 7],
    [0, 7],
    [-1, undefined],
  ])('the notice %i days away is stage %s', (days, stage) => {
    const [draft] = run([contract('notice', days)]);
    if (stage === undefined) expect(draft).toBeUndefined();
    else
      expect(draft).toMatchObject({
        kind: 'CONTRACT_NOTICE',
        key: `contract:c1:notice:${on(days)}:${stage}`,
        params: { name: 'Fibra', date: on(days) },
      });
  });

  it('end, lock-in and promotion each have their own kind and key', () => {
    expect(kinds([contract('end', 10)])).toEqual(['CONTRACT_END']);
    expect(kinds([contract('lockin', 10)])).toEqual(['CONTRACT_LOCKIN_END']);
    expect(kinds([contract('promo', 10)])).toEqual(['CONTRACT_PROMO_END']);
  });

  it('a contract whose name cannot be read is not alerted', () => {
    const orphan = { ...contract('end', 10), contractId: 'c-other' } as CalendarEvent;
    expect(kinds([orphan])).toEqual([]);
  });
});

describe('warranties end: thirty days ahead, nearer stage only', () => {
  it('uses the product name from the calendar and the stage', () => {
    const warranty = event({
      id: 'warranty:w1:end',
      source: 'WARRANTY',
      direction: 'NONE',
      status: 'INFO',
      countsInTotal: false,
      title: 'Frigorífico',
      date: on(20),
    });
    expect(run([warranty])[0]).toMatchObject({
      kind: 'WARRANTY_END',
      key: `warranty:w1:${on(20)}:30`,
      params: { name: 'Frigorífico', date: on(20) },
      link: '/garantias',
    });
  });
});

describe('review items of the money kinds', () => {
  it('each open item is one alert, keyed by its id', () => {
    const drafts = run([], [{ id: 'r1', title: 'Cobrança acima do contrato' }]);
    expect(drafts).toEqual([{ key: 'review:r1', kind: 'REVIEW_ITEM', params: { title: 'Cobrança acima do contrato' }, link: '/atencao' }]);
  });
});
