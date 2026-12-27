import { describe, expect, it, vi } from 'vitest';
import { RobotsCache } from '../extraction';
import { InMemoryPriceTrackingRepository } from './in-memory-repository';
import { FETCH_ITEM_JOB, PriceTrackingService } from './price-tracking.service';
import type { TrackedItem } from './ports';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const NOW = new Date('2026-12-26T12:00:00Z');
const SIX_HOURS = 6 * 3_600_000;

function item(id: string, householdId: string, lastCheckedAt: Date | null): TrackedItem {
  return {
    id,
    householdId,
    sourceUrl: `https://shop.example.eu/${id}`,
    storeKey: 'generic',
    name: id,
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '10.00',
    availability: 'IN_STOCK',
    targetPrice: null,
    targetCurrency: null,
    lastCheckedAt,
    lastFailureReason: null,
    status: 'ACTIVE',
    createdAt: new Date('2026-12-01T00:00:00Z'),
  };
}

function setup() {
  const repo = new InMemoryPriceTrackingRepository();
  const enqueue = vi.fn().mockResolvedValue('job-1');
  const service = new PriceTrackingService({
    repo,
    fetch: { resolve: () => Promise.resolve(['93.184.216.34']), transport: () => Promise.reject(new Error('no network in tests')) },
    robots: new RobotsCache(),
    now: () => NOW,
    newId: () => 'unused',
    queue: { enqueue },
  });
  return { repo, enqueue, service };
}

describe('PriceTrackingService.enqueueDueChecks', () => {
  it('queues a fetch for every item not checked within the interval, never checked first', async () => {
    const { repo, enqueue, service } = setup();
    await repo.insertItem(item('recent', HOUSE_A, new Date(NOW.getTime() - 1_000)));
    await repo.insertItem(item('stale', HOUSE_A, new Date(NOW.getTime() - SIX_HOURS - 1)));
    await repo.insertItem(item('never', HOUSE_A, null));

    const queued = await service.enqueueDueChecks(HOUSE_A, SIX_HOURS, 50);

    expect(queued).toBe(2);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls.map((c) => (c[0] as { payload: unknown }).payload)).toEqual([{ itemId: 'never' }, { itemId: 'stale' }]);
    for (const [input] of enqueue.mock.calls as [unknown][]) {
      expect(input).toMatchObject({ householdId: HOUSE_A, kind: FETCH_ITEM_JOB, runAfter: NOW });
    }
  });

  it('queues again a pending item whose first read was lost, so the next pass recovers it', async () => {
    const { repo, enqueue, service } = setup();
    // Pending as stored by requestItem: never checked, failure reason 'pending', no job left.
    await repo.insertItem({ ...item('lost-pending', HOUSE_A, null), lastFailureReason: 'pending' });

    expect(await service.enqueueDueChecks(HOUSE_A, SIX_HOURS, 50)).toBe(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({ householdId: HOUSE_A, payload: { itemId: 'lost-pending' } });
  });

  it('never queues another household item, even when it is due', async () => {
    const { repo, enqueue, service } = setup();
    await repo.insertItem(item('of-b', HOUSE_B, null));

    expect(await service.enqueueDueChecks(HOUSE_A, SIX_HOURS, 50)).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('respects the limit per run', async () => {
    const { repo, enqueue, service } = setup();
    for (const id of ['a', 'b', 'c']) await repo.insertItem(item(id, HOUSE_A, null));

    expect(await service.enqueueDueChecks(HOUSE_A, SIX_HOURS, 2)).toBe(2);
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it('rejects a limit below one', async () => {
    const { service } = setup();
    await expect(service.enqueueDueChecks(HOUSE_A, SIX_HOURS, 0)).rejects.toThrow(/limit/);
  });
});
