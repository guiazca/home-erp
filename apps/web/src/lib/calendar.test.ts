import { describe, expect, it } from 'vitest';
import { addIsoDays, monthGrid, monthRange, shiftMonth, statusLabel } from './calendar';

describe('calendar dates', () => {
  it('knows month lengths, leap years and year changes without time zones', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(addIsoDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('builds Monday-first weeks with every day exactly once', () => {
    const grid = monthGrid('2026-11'); // 1 November 2026 is a Sunday
    expect(grid[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(grid.flat().filter(Boolean)).toHaveLength(30);
    expect(grid.every((w) => w.length === 7)).toBe(true);
  });

  it('words a received top-up as received, not paid', () => {
    expect(statusLabel({ status: 'PAID', direction: 'IN', source: 'BENEFIT_TOPUP' })).toBe('Recebido');
    expect(statusLabel({ status: 'PAID', direction: 'OUT', source: 'BILL' })).toBe('Pago');
    expect(statusLabel({ status: 'PAID', direction: 'OUT', source: 'MANUAL' })).toBe('Concluído');
  });

  it.each([
    ['PARTIALLY_PAID' as const, 'Recebido em parte'],
    ['OVERDUE' as const, 'Em atraso'],
  ])('words an incoming %s as «%s», not with the outgoing wording', (status, label) => {
    expect(statusLabel({ status, direction: 'IN', source: 'BENEFIT_TOPUP' })).toBe(label);
  });

  it('keeps the outgoing wording for an incoming status that has no received form', () => {
    expect(statusLabel({ status: 'CONFIRMED', direction: 'IN', source: 'BENEFIT_TOPUP' })).toBe('Confirmado');
    expect(statusLabel({ status: 'FORECAST', direction: 'IN', source: 'MANUAL' })).toBe('Previsto');
  });

  it('calls only a manual PAID entry «Concluído»; a manual overdue one keeps the status words', () => {
    expect(statusLabel({ status: 'OVERDUE', direction: 'OUT', source: 'MANUAL' })).toBe('Vencido');
    expect(statusLabel({ status: 'PARTIALLY_PAID', direction: 'OUT', source: 'MANUAL' })).toBe('Pago em parte');
  });
});

describe('monthRange and monthGrid boundaries', () => {
  it('ends a 31-day month on the 31st and a 30-day month on the 30th', () => {
    expect(monthRange('2026-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(monthRange('2026-04')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('keeps the first day of a month on the right weekday in the grid', () => {
    // 1 January 2027 is a Friday: four blanks before it in a Monday-first week.
    expect(monthGrid('2027-01')[0]).toEqual([null, null, null, null, '2027-01-01', '2027-01-02', '2027-01-03']);
  });
});
