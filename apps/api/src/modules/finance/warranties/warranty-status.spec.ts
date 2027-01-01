import { describe, expect, it } from 'vitest';
import { warrantyStatus } from './warranty-status';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('warrantyStatus', () => {
  const today = day('2027-01-01');

  it('is ACTIVE when the end is more than 60 days away', () => {
    expect(warrantyStatus(day('2027-03-03'), today)).toBe('ACTIVE');
  });

  it('is ENDING from 60 days before the end, up to and including the last day', () => {
    expect(warrantyStatus(day('2027-03-02'), today)).toBe('ENDING');
    expect(warrantyStatus(today, today)).toBe('ENDING');
  });

  it('is ENDED from the day after the end', () => {
    expect(warrantyStatus(day('2026-12-31'), today)).toBe('ENDED');
  });

  it('counts whole days across leap days', () => {
    expect(warrantyStatus(day('2028-03-01'), day('2028-02-28'))).toBe('ENDING');
    expect(warrantyStatus(day('2028-02-27'), day('2028-02-28'))).toBe('ENDED');
  });
});
