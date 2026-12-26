import { describe, expect, it } from 'vitest';
import { dueItemIds } from './due-items';

const now = new Date('2026-12-24T08:00:00Z');
const H = 60 * 60_000;

describe('dueItemIds', () => {
  it('returns items never checked first, then the oldest checks', () => {
    const items = [
      { id: 'recent', lastCheckedAt: new Date(now.getTime() - 2 * H), status: 'ACTIVE' as const },
      { id: 'never', lastCheckedAt: null, status: 'ACTIVE' as const },
      { id: 'old', lastCheckedAt: new Date(now.getTime() - 30 * H), status: 'ACTIVE' as const },
    ];
    expect(dueItemIds(items, now, 6 * H)).toEqual(['never', 'old']);
  });

  it('skips paused items', () => {
    const items = [{ id: 'p', lastCheckedAt: null, status: 'PAUSED' as const }];
    expect(dueItemIds(items, now, H)).toEqual([]);
  });

  it('limits the batch size', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ id: `i${i}`, lastCheckedAt: null, status: 'ACTIVE' as const }));
    expect(dueItemIds(items, now, H, 2)).toHaveLength(2);
  });

  it('treats an item checked exactly minIntervalMs ago as due, and one checked a moment earlier as not due', () => {
    const exact = [{ id: 'exact', lastCheckedAt: new Date(now.getTime() - 6 * H), status: 'ACTIVE' as const }];
    expect(dueItemIds(exact, now, 6 * H)).toEqual(['exact']);
    const justBefore = [{ id: 'early', lastCheckedAt: new Date(now.getTime() - 6 * H + 1), status: 'ACTIVE' as const }];
    expect(dueItemIds(justBefore, now, 6 * H)).toEqual([]);
  });

  it('uses 50 as the default batch limit when none is given', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ id: `i${i}`, lastCheckedAt: null, status: 'ACTIVE' as const }));
    expect(dueItemIds(items, now, H)).toHaveLength(50);
  });
});

describe('dueItemIds ordering of never-checked items', () => {
  it('keeps two never-checked items in input order without NaN comparisons', () => {
    const items = [
      { id: 'first', lastCheckedAt: null, status: 'ACTIVE' as const },
      { id: 'second', lastCheckedAt: null, status: 'ACTIVE' as const },
      { id: 'checked', lastCheckedAt: new Date(now.getTime() - 30 * H), status: 'ACTIVE' as const },
    ];
    expect(dueItemIds(items, now, H)).toEqual(['first', 'second', 'checked']);
  });
});

describe('dueItemIds ordering of never-checked items', () => {
  it('keeps two never-checked items in input order without NaN comparisons', () => {
    const items = [
      { id: 'first', lastCheckedAt: null, status: 'ACTIVE' as const },
      { id: 'second', lastCheckedAt: null, status: 'ACTIVE' as const },
      { id: 'checked', lastCheckedAt: new Date(now.getTime() - 30 * H), status: 'ACTIVE' as const },
    ];
    expect(dueItemIds(items, now, H)).toEqual(['first', 'second', 'checked']);
  });
});
