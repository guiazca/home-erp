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
});
