import { describe, expect, it } from 'vitest';
import { startPeriodicRefresh, type TimerPort } from './epic-schedule';
import type { EpicRefreshResult } from './epic-refresh';

/** Timer port that records callbacks so tests can fire them on demand. */
function fakeTimers() {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; delayMs: number }>();
  const timers: TimerPort = {
    setTimer(callback, delayMs) {
      const id = nextId++;
      pending.set(id, { callback, delayMs });
      return id;
    },
    clearTimer(id) {
      pending.delete(id as number);
    },
  };
  return {
    timers,
    pendingCount: () => pending.size,
    fireAll: () => {
      for (const [id, entry] of [...pending.entries()]) {
        pending.delete(id);
        entry.callback();
      }
    },
  };
}

const ok: EpicRefreshResult = { status: 'ok', stored: 1 };

describe('startPeriodicRefresh', () => {
  it('runs once straight away and then waits the interval before the next run', async () => {
    const timers = fakeTimers();
    let runs = 0;
    const refresh = (): Promise<EpicRefreshResult> => {
      runs += 1;
      return Promise.resolve(ok);
    };

    const schedule = startPeriodicRefresh({ refresh, intervalMs: 60_000, timers: timers.timers });
    await Promise.resolve();

    expect(runs).toBe(1);
    expect(timers.pendingCount()).toBe(1);
    schedule.stop();
  });

  it('keeps running on the interval after each run completes', async () => {
    const timers = fakeTimers();
    let runs = 0;
    const refresh = (): Promise<EpicRefreshResult> => {
      runs += 1;
      return Promise.resolve(ok);
    };

    const schedule = startPeriodicRefresh({ refresh, intervalMs: 60_000, timers: timers.timers });
    await Promise.resolve();
    timers.fireAll();
    await Promise.resolve();

    expect(runs).toBe(2);
    schedule.stop();
  });

  it('stops scheduling after stop is called', async () => {
    const timers = fakeTimers();
    let runs = 0;
    const refresh = (): Promise<EpicRefreshResult> => {
      runs += 1;
      return Promise.resolve(ok);
    };

    const schedule = startPeriodicRefresh({ refresh, intervalMs: 60_000, timers: timers.timers });
    await Promise.resolve();
    schedule.stop();

    expect(timers.pendingCount()).toBe(0);
    expect(runs).toBe(1);
  });

  it('keeps the schedule alive when refresh throws synchronously', async () => {
    const timers = fakeTimers();
    const refresh = (): Promise<EpicRefreshResult> => {
      throw new Error('sync boom');
    };
    const schedule = startPeriodicRefresh({ refresh, intervalMs: 1000, timers: timers.timers });
    await new Promise((resolve) => setImmediate(resolve));
    expect(timers.pendingCount()).toBe(1);
    schedule.stop();
  });

  it('keeps the schedule alive when a run throws unexpectedly', async () => {
    const timers = fakeTimers();
    let runs = 0;
    const refresh = (): Promise<EpicRefreshResult> => {
      runs += 1;
      return Promise.reject(new Error('unexpected'));
    };

    const schedule = startPeriodicRefresh({ refresh, intervalMs: 60_000, timers: timers.timers });
    await Promise.resolve();
    await Promise.resolve();

    expect(timers.pendingCount()).toBe(1);
    timers.fireAll();
    await Promise.resolve();
    expect(runs).toBe(2);
    schedule.stop();
  });

  it('rejects an interval that is not a positive number of milliseconds', () => {
    const timers = fakeTimers();
    const refresh = (): Promise<EpicRefreshResult> => Promise.resolve(ok);

    expect(() => startPeriodicRefresh({ refresh, intervalMs: 0, timers: timers.timers })).toThrow(RangeError);
    expect(() => startPeriodicRefresh({ refresh, intervalMs: Number.NaN, timers: timers.timers })).toThrow(RangeError);
  });
});
