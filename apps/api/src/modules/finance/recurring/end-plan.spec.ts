import { describe, expect, it } from 'vitest';
import { lastChargeDate, planEnd, proportionalAmount, type Schedule } from './end-plan';

const monthly20: Schedule = { startDate: new Date('2026-01-20'), frequency: 'MONTHLY', dayOfMonth: 20 };

describe('proportionalAmount', () => {
  it('prices the days used over 30: 21 days of 15.99 is 11.19', () => {
    expect(proportionalAmount('15.99', 'MONTHLY', new Date('2026-01-20'), new Date('2026-02-10'), 'EUR')).toBe('11.19');
  });

  it("rounds to the currency's own minor units (FIN-12): yen has no cents", () => {
    // 1000 × 10 ÷ 30 = 333.33…: a yen amount is whole units, never 333.33.
    expect(proportionalAmount('1000', 'MONTHLY', new Date('2026-01-01'), new Date('2026-01-11'), 'JPY')).toBe('333');
  });

  it('rounds half up to the cent', () => {
    // 0.05 × 15 ÷ 30 = 0.025: half up gives 0.03 (half even would give 0.02).
    expect(proportionalAmount('0.05', 'MONTHLY', new Date('2026-01-20'), new Date('2026-02-04'), 'EUR')).toBe('0.03');
  });

  it('uses the length of the cycle for other frequencies', () => {
    // 10.00 × 3 ÷ 7 = 4.2857…
    expect(proportionalAmount('10.00', 'WEEKLY', new Date('2026-01-05'), new Date('2026-01-08'))).toBe('4.29');
  });

  it('is null when the cancel date is the period start: the period was used in full', () => {
    expect(proportionalAmount('15.99', 'MONTHLY', new Date('2026-01-20'), new Date('2026-01-20'), 'EUR')).toBeNull();
  });

  it('never exceeds the full cycle', () => {
    expect(proportionalAmount('30.00', 'MONTHLY', new Date('2026-01-20'), new Date('2026-03-20'), 'EUR')).toBe('30.00');
  });
});

describe('planEnd', () => {
  it('ADVANCE stops on the cancel date with no estimate', () => {
    expect(planEnd(monthly20, new Date('2026-02-10'), 'ADVANCE', '15.99')).toEqual({
      cutoff: new Date('2026-02-10'),
      estimate: null,
    });
  });

  it('ARREARS cuts at the first due date on or after the cancel date, pre-filled', () => {
    expect(planEnd(monthly20, new Date('2026-02-10'), 'ARREARS', '15.99')).toEqual({
      cutoff: new Date('2026-02-20'),
      estimate: '11.19',
    });
  });

  it('ARREARS of a variable bill has no estimate unless one is given', () => {
    expect(planEnd(monthly20, new Date('2026-02-10'), 'ARREARS', null)).toEqual({
      cutoff: new Date('2026-02-20'),
      estimate: null,
    });
    expect(planEnd(monthly20, new Date('2026-02-10'), 'ARREARS', null, '42.50').estimate).toBe('42.50');
  });

  it('an estimate given by the owner replaces the computed one', () => {
    expect(planEnd(monthly20, new Date('2026-02-10'), 'ARREARS', '15.99', '10.00').estimate).toBe('10.00');
  });
});

describe('lastChargeDate', () => {
  it('ADVANCE: the last charge is the due date on or before the cancel date', () => {
    expect(lastChargeDate(monthly20, new Date('2026-02-10'), 'ADVANCE')).toEqual(new Date('2026-01-20'));
  });

  it('ARREARS: the last charge is the partial one, on the next due date', () => {
    expect(lastChargeDate(monthly20, new Date('2026-02-10'), 'ARREARS')).toEqual(new Date('2026-02-20'));
  });
});
