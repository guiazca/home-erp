/**
 * Orphan collection scheduler (#132): overlap skip, failure containment and
 * the timer lifecycle. The collector is a controllable stub so each timing
 * case is deterministic; the real collector is covered by
 * orphan-collection.itest.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CollectionReport } from '../../src/platform/storage/orphan-collector';
import { OrphanCollectionScheduler } from '../../src/platform/storage/orphan-collection-scheduler';

const REPORT: CollectionReport = { scanned: 2, deleted: 1, failed: 0 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('OrphanCollectionScheduler', () => {
  it('returns the collector report of a run', async () => {
    const scheduler = new OrphanCollectionScheduler({ run: async () => REPORT });

    await expect(scheduler.runOnce()).resolves.toEqual(REPORT);
  });

  it('skips a run that overlaps the one in progress, and runs again after it ends', async () => {
    const first = deferred<CollectionReport>();
    const run = vi.fn<() => Promise<CollectionReport>>().mockReturnValueOnce(first.promise).mockResolvedValue(REPORT);
    const scheduler = new OrphanCollectionScheduler({ run });

    const inFlight = scheduler.runOnce();
    const overlapping = await scheduler.runOnce();

    expect(overlapping).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);

    first.resolve(REPORT);
    await expect(inFlight).resolves.toEqual(REPORT);

    await expect(scheduler.runOnce()).resolves.toEqual(REPORT);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('contains a failing run: returns null, does not throw, and clears the overlap guard', async () => {
    const run = vi.fn<() => Promise<CollectionReport>>().mockRejectedValueOnce(new Error('disco cheio')).mockResolvedValue(REPORT);
    const scheduler = new OrphanCollectionScheduler({ run });

    await expect(scheduler.runOnce()).resolves.toBeNull();
    // The guard was released, so the next run is not skipped.
    await expect(scheduler.runOnce()).resolves.toEqual(REPORT);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it('start runs the collector on each interval, and stop ends the timer', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => REPORT);
    const scheduler = new OrphanCollectionScheduler({ run });

    scheduler.start(1000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(3);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('a failing timer run does not stop the timer', async () => {
    vi.useFakeTimers();
    const run = vi.fn<() => Promise<CollectionReport>>().mockRejectedValueOnce(new Error('falhou')).mockResolvedValue(REPORT);
    const scheduler = new OrphanCollectionScheduler({ run });

    scheduler.start(1000);
    await vi.advanceTimersByTimeAsync(3000);
    scheduler.stop();

    expect(run).toHaveBeenCalledTimes(3);
  });

  it('start is idempotent: a second start does not add a second timer', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => REPORT);
    const scheduler = new OrphanCollectionScheduler({ run });

    scheduler.start(1000);
    scheduler.start(1000);
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.stop();

    expect(run).toHaveBeenCalledTimes(2);
  });
});
