import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { lockInEndFromMonths, lockInMonthsOf, resolveLockInUntil } from './lock-in';

// Expected values written by hand from the rule: the day before the same day `months`
// later, clamped to the month end. Not computed by the code under test.
describe('lock-in end from a duration', () => {
  it.each([
    ['2026-01-01', 12, '2026-12-31'],
    ['2026-03-15', 6, '2026-09-14'],
    ['2026-01-01', 24, '2027-12-31'],
    // FIN-68: a start on day 29-31 whose day does not exist in the target month ends on the month end.
    ['2026-08-31', 6, '2027-02-28'],
    ['2026-08-30', 6, '2027-02-28'],
    ['2026-08-28', 6, '2027-02-27'],
    // 2028 is a leap year: the month end is 29 February.
    ['2027-11-30', 3, '2028-02-29'],
    ['2027-12-15', 6, '2028-06-14'],
  ])('starts %s for %i months and ends %s', (start, months, end) => {
    expect(lockInEndFromMonths(start, months)).toBe(end);
  });

  it('a lock-in that starts on the first day ends on the last day of the month before', () => {
    expect(lockInEndFromMonths('2026-02-01', 1)).toBe('2026-02-28');
  });
});

describe('lock-in months of a stored end', () => {
  it('recovers the duration a stored end date came from', () => {
    expect(lockInMonthsOf('2026-01-01', '2026-12-31')).toBe(12);
    expect(lockInMonthsOf('2026-03-15', '2026-09-14')).toBe(6);
  });

  it('is null when the end date is not the end of a whole number of months', () => {
    expect(lockInMonthsOf('2026-01-01', '2026-06-30')).toBe(6);
    expect(lockInMonthsOf('2026-01-01', '2026-06-15')).toBeNull();
  });
});

describe('resolving what a request means for the stored lock-in end', () => {
  it('a duration is counted from the start date', () => {
    expect(resolveLockInUntil({ lockInMonths: 12 }, '2026-01-01')).toBe('2026-12-31');
  });

  it('null clears the duration, and the stored end with it', () => {
    expect(resolveLockInUntil({ lockInMonths: null }, '2026-01-01')).toBeNull();
  });

  it('a typed end date is kept as it is', () => {
    expect(resolveLockInUntil({ lockInUntil: '2027-03-31' }, '2026-01-01')).toBe('2027-03-31');
    expect(resolveLockInUntil({ lockInUntil: null }, '2026-01-01')).toBeNull();
  });

  it('nothing sent leaves the stored end alone', () => {
    expect(resolveLockInUntil({}, '2026-01-01')).toBeUndefined();
  });

  it('refuses a duration and a date together', () => {
    expect(() => resolveLockInUntil({ lockInMonths: 12, lockInUntil: '2026-12-31' }, '2026-01-01')).toThrow(BadRequestException);
  });
});
