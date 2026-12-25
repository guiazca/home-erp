import { describe, expect, it } from 'vitest';
import { refreshBatch } from './refresh-batch';

const ref = (householdId: string, itemId: string) => ({ householdId, itemId });

describe('refreshBatch', () => {
  it('refreshes every reference and counts ok, missing and failed results', async () => {
    const outcomes: Record<string, 'ok' | 'missing' | 'throw'> = { a: 'ok', b: 'missing', c: 'throw' };
    const summary = await refreshBatch(
      [ref('h1', 'a'), ref('h1', 'b'), ref('h2', 'c')],
      {
        refresh: (_householdId, itemId) => {
          if (outcomes[itemId] === 'throw') throw new Error('network');
          return Promise.resolve(outcomes[itemId] === 'ok' ? { ok: true, alerted: false, price: '10.00' } : null);
        },
      },
      2,
    );

    expect(summary).toEqual({ refreshed: 1, missing: 1, failed: 1 });
  });

  it('passes the household of each reference to the refresh, so no cross-household refresh happens', async () => {
    const seen: string[] = [];
    await refreshBatch(
      [ref('h1', 'a'), ref('h2', 'b')],
      {
        refresh: (householdId, itemId) => {
          seen.push(`${householdId}:${itemId}`);
          return Promise.resolve({ ok: false, reason: 'price-not-found' });
        },
      },
      1,
    );

    expect(seen).toEqual(['h1:a', 'h2:b']);
  });

  it('never runs more refreshes at the same time than the concurrency limit', async () => {
    let running = 0;
    let peak = 0;
    const refs = Array.from({ length: 10 }, (_, i) => ref('h1', `item-${i}`));

    await refreshBatch(
      refs,
      {
        refresh: async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((resolve) => setTimeout(resolve, 1));
          running -= 1;
          return { ok: true, alerted: false, price: '1.00' };
        },
      },
      3,
    );

    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });

  it('returns zeros for an empty batch without calling refresh', async () => {
    const summary = await refreshBatch(
      [],
      {
        refresh: () => {
          throw new Error('must not be called');
        },
      },
      4,
    );

    expect(summary).toEqual({ refreshed: 0, missing: 0, failed: 0 });
  });

  it('rejects a concurrency limit below one', async () => {
    await expect(refreshBatch([ref('h1', 'a')], { refresh: () => Promise.resolve(null) }, 0)).rejects.toThrow(
      'concurrency must be at least 1',
    );
  });
});
