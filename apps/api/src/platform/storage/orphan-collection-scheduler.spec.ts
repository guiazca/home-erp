import { describe, expect, it, vi } from 'vitest';
import { OrphanCollectionScheduler } from './orphan-collection-scheduler';
import type { CollectionReport } from './orphan-collector';

const EMPTY: CollectionReport = { scanned: 0, deleted: 0, failed: 0 };

describe('OrphanCollectionScheduler (#132)', () => {
  it('never runs two collections at once: an overlapping call is skipped', async () => {
    let release!: () => void;
    const run = vi.fn(() => new Promise<CollectionReport>((resolve) => (release = () => resolve(EMPTY))));
    const scheduler = new OrphanCollectionScheduler({ run });

    const first = scheduler.runOnce();
    const second = await scheduler.runOnce();
    release();

    expect(second).toBeNull();
    expect(await first).toEqual(EMPTY);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs again once the previous collection has finished', async () => {
    const run = vi.fn(() => Promise.resolve(EMPTY));
    const scheduler = new OrphanCollectionScheduler({ run });
    await scheduler.runOnce();
    await scheduler.runOnce();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops its timer when stopped', async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn(() => Promise.resolve(EMPTY));
      const scheduler = new OrphanCollectionScheduler({ run });
      scheduler.start(1000);
      await vi.advanceTimersByTimeAsync(2500);
      scheduler.stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('stopping waits for the run in progress, so a shutdown never cuts a collection in half (senior review, 02 L3-09)', async () => {
    let finish!: (r: unknown) => void;
    const collector = { run: vi.fn(() => new Promise((resolve) => (finish = resolve))) };
    const scheduler = new OrphanCollectionScheduler(collector as never);
    const running = scheduler.runOnce();
    let stopped = false;
    const stopping = scheduler.stopAndWait().then(() => (stopped = true));
    await new Promise((r) => setImmediate(r));
    expect(stopped).toBe(false);
    finish({ scanned: 0, deleted: 0, failed: 0 });
    await Promise.all([running, stopping]);
    expect(stopped).toBe(true);
  });
});
