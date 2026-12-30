import { afterEach, describe, expect, it, vi } from 'vitest';
import { PriceCheckScheduler } from './price-check-scheduler';

afterEach(() => vi.useRealTimers());

describe('PriceCheckScheduler', () => {
  it('drains the queue every minute and queues due reads only once an hour', async () => {
    vi.useFakeTimers();
    const findMany = vi.fn().mockResolvedValue([]);
    const queryRaw = vi.fn().mockResolvedValue([]);
    const scheduler = new PriceCheckScheduler(
      { priceTrackingItem: { findMany }, backgroundJob: { deleteMany: () => Promise.resolve({ count: 0 }) }, $queryRaw: queryRaw } as never,
      {} as never,
      { current: () => null, beginWork: () => () => undefined } as never,
    );

    scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    expect(queryRaw).toHaveBeenCalledTimes(60);
    expect(findMany).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(findMany).toHaveBeenCalledTimes(2);
    scheduler.onApplicationShutdown();
  });
});
