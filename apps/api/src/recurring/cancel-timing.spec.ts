import { describe, expect, it } from 'vitest';
import { dueOnOrAfter, dueOnOrBefore, lastChargeDate, planEnd, proportionalAmount, type Schedule } from './end-plan';
import { nextDueDates, samePeriod } from './due-dates';

/*
 * When a recurring rule ends: which charge is the last one, and what the final charge is
 * pre-filled with (ARREARS). Calendar values are written out by hand.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const monthly: Schedule = { startDate: D('2026-01-10'), frequency: 'MONTHLY', dayOfMonth: 10 };

describe('planEnd: where a cancellation cuts the rule', () => {
  it('ADVANCE (a subscription paid at its start): the cut-off is the cancel date and nothing is pre-filled', () => {
    expect(planEnd(monthly, D('2026-03-25'), 'ADVANCE', '40')).toEqual({ cutoff: D('2026-03-25'), estimate: null });
  });

  it('ARREARS (a bill paid at its end): the final charge falls on the next due date, pre-filled for the days used', () => {
    // Cancelled on 25 March: the period began on 10 March and 15 days were used of a 30-day month.
    // 90 x 15 / 30 = 45.00, and the charge falls on 10 April.
    expect(planEnd(monthly, D('2026-03-25'), 'ARREARS', '90')).toEqual({ cutoff: D('2026-04-10'), estimate: '45.00' });
  });

  it('ARREARS with an amount the owner corrected: the correction replaces the computed estimate', () => {
    expect(planEnd(monthly, D('2026-03-25'), 'ARREARS', '90', '12.5').estimate).toBe('12.5');
  });

  it('ARREARS of a variable bill (no expected amount): nothing is pre-filled unless the owner gives one', () => {
    expect(planEnd(monthly, D('2026-03-25'), 'ARREARS', null).estimate).toBeNull();
  });

  it('ARREARS cancelled on the first day of the period: the period was not used, so no estimate', () => {
    expect(planEnd(monthly, D('2026-03-10'), 'ARREARS', '90').estimate).toBeNull();
  });
});

describe('proportionalAmount: expected / base x days used', () => {
  it('rounds half up to cents', () => {
    // 10 x 10 / 30 = 3.333… -> 3.33; 10 x 5 / 30 = 1.666… -> 1.67
    expect(proportionalAmount('10', 'MONTHLY', D('2026-03-10'), D('2026-03-20'))).toBe('3.33');
    expect(proportionalAmount('10', 'MONTHLY', D('2026-03-10'), D('2026-03-15'))).toBe('1.67');
  });

  it('never prices more days than one full cycle', () => {
    // A weekly rule has a base of 7 days: 10 days used still price as one full week, 30.00.
    expect(proportionalAmount('30', 'WEEKLY', D('2026-03-02'), D('2026-03-12'))).toBe('30.00');
  });

  it('is null when no day was used', () => {
    expect(proportionalAmount('30', 'MONTHLY', D('2026-03-10'), D('2026-03-10'))).toBeNull();
  });
});

describe('dueOnOrBefore / dueOnOrAfter / lastChargeDate: the due dates around a cancellation', () => {
  it('finds the due dates on either side of the cancel date', () => {
    expect(dueOnOrBefore(monthly, D('2026-03-25'))).toEqual(D('2026-03-10'));
    expect(dueOnOrAfter(monthly, D('2026-03-25'))).toEqual(D('2026-04-10'));
  });

  it('has no due date before the rule starts', () => {
    expect(dueOnOrBefore(monthly, D('2025-12-01'))).toBeNull();
  });

  it("a subscription's last charge is the one already paid; a bill's is the one after the cancel date", () => {
    expect(lastChargeDate(monthly, D('2026-03-25'), 'ADVANCE')).toEqual(D('2026-03-10'));
    expect(lastChargeDate(monthly, D('2026-03-25'), 'ARREARS')).toEqual(D('2026-04-10'));
  });
});

describe('nextDueDates: the due dates still to come, from a given day', () => {
  it('skips the weekly dates already past, keeping the rhythm of the rule', () => {
    // Weekly from 5 January: 26 January is past on 1 February; the next are 2 and 9 February.
    expect(nextDueDates(D('2026-01-05'), 'WEEKLY', null, 2, D('2026-02-01'))).toEqual([D('2026-02-02'), D('2026-02-09')]);
  });

  it('clamps a day that a month does not have: the 31st falls on the 28th in February', () => {
    expect(nextDueDates(D('2026-01-31'), 'MONTHLY', null, 3, D('2026-01-15'))).toEqual([D('2026-01-31'), D('2026-02-28'), D('2026-03-31')]);
  });

  it('steps a quarterly rule by three months', () => {
    expect(nextDueDates(D('2026-01-31'), 'QUARTERLY', null, 3, D('2026-01-15'))).toEqual([
      D('2026-01-31'),
      D('2026-04-30'),
      D('2026-07-31'),
    ]);
  });

  it('uses the day the owner set, not the day the rule started', () => {
    expect(nextDueDates(D('2026-01-01'), 'MONTHLY', 20, 1, D('2026-01-05'))).toEqual([D('2026-01-20')]);
  });
});

describe('samePeriod: one charge per billing period', () => {
  it('a weekly rule: two dates less than half a week apart are the same period', () => {
    expect(samePeriod('WEEKLY', D('2026-03-01'), D('2026-03-04'))).toBe(true);
    expect(samePeriod('WEEKLY', D('2026-03-01'), D('2026-03-06'))).toBe(false);
  });

  it('a monthly rule: the same civil month is one period, the turn of the month is not', () => {
    expect(samePeriod('MONTHLY', D('2026-03-01'), D('2026-03-31'))).toBe(true);
    expect(samePeriod('MONTHLY', D('2026-03-31'), D('2026-04-01'))).toBe(false);
  });
});
