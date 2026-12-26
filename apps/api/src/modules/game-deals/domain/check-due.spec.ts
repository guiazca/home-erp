import { describe, expect, it } from 'vitest';
import { checkDueSuppliers, type SupplierCheckState } from './check-due';

const now = new Date('2026-12-27T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;

describe('checkDueSuppliers', () => {
  it('treats a supplier that was never checked as due', () => {
    const states: SupplierCheckState[] = [{ supplierKey: 'epic', lastCheckedAt: null, minIntervalMs: HOUR }];

    expect(checkDueSuppliers(states, now)).toEqual([{ supplierKey: 'epic', dueAt: now }]);
  });

  it('leaves out a supplier checked less than the minimum interval ago', () => {
    const states: SupplierCheckState[] = [{ supplierKey: 'epic', lastCheckedAt: new Date(now.getTime() - HOUR / 2), minIntervalMs: HOUR }];

    expect(checkDueSuppliers(states, now)).toEqual([]);
  });

  it('includes a supplier exactly when the minimum interval has elapsed', () => {
    const states: SupplierCheckState[] = [{ supplierKey: 'epic', lastCheckedAt: new Date(now.getTime() - HOUR), minIntervalMs: HOUR }];

    expect(checkDueSuppliers(states, now)).toEqual([{ supplierKey: 'epic', dueAt: now }]);
  });

  it('reports when a not-yet-due supplier will next be allowed', () => {
    const last = new Date(now.getTime() - HOUR / 4);
    const states: SupplierCheckState[] = [{ supplierKey: 'epic', lastCheckedAt: last, minIntervalMs: HOUR }];

    const result = checkDueSuppliers(states, now, { includeNotDue: true });

    expect(result).toEqual([{ supplierKey: 'epic', dueAt: new Date(last.getTime() + HOUR) }]);
  });

  it('keeps the order of the input and filters each supplier independently', () => {
    const states: SupplierCheckState[] = [
      { supplierKey: 'gog', lastCheckedAt: new Date(now.getTime() - 2 * HOUR), minIntervalMs: HOUR },
      { supplierKey: 'epic', lastCheckedAt: new Date(now.getTime() - 10 * 60_000), minIntervalMs: HOUR },
      { supplierKey: 'steam', lastCheckedAt: null, minIntervalMs: 6 * HOUR },
    ];

    expect(checkDueSuppliers(states, now).map((d) => d.supplierKey)).toEqual(['gog', 'steam']);
  });

  it('rejects a non-positive or non-finite minimum interval', () => {
    for (const minIntervalMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => checkDueSuppliers([{ supplierKey: 'epic', lastCheckedAt: null, minIntervalMs }], now)).toThrow(RangeError);
    }
  });

  it('does not mutate the input states', () => {
    const states: SupplierCheckState[] = [{ supplierKey: 'epic', lastCheckedAt: null, minIntervalMs: HOUR }];
    const snapshot = JSON.stringify(states);

    checkDueSuppliers(states, now);

    expect(JSON.stringify(states)).toBe(snapshot);
  });
});
