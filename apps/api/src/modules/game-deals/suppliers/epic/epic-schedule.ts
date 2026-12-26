import type { EpicRefreshResult } from './epic-refresh';

/** Minimal timer port, injected so the schedule can be tested without real time. */
export interface TimerPort {
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface PeriodicRefreshDeps {
  refresh: () => Promise<EpicRefreshResult>;
  intervalMs: number;
  timers: TimerPort;
}

export interface PeriodicRefresh {
  stop: () => void;
}

/**
 * Runs `refresh` now and then every `intervalMs`, measured from the end of the
 * previous run, so runs never overlap. A run that throws does not stop the schedule.
 *
 * This only decides when to call `refresh`. The rules about what a run may do
 * (keep the catalogue on failure, skip overlapping runs) stay in `createEpicRefresher`.
 */
export function startPeriodicRefresh(deps: PeriodicRefreshDeps): PeriodicRefresh {
  if (!Number.isFinite(deps.intervalMs) || deps.intervalMs <= 0) {
    throw new RangeError(`intervalMs must be a positive number, got ${deps.intervalMs}`);
  }

  let stopped = false;
  let handle: unknown = undefined;

  const scheduleNext = (): void => {
    if (stopped) return;
    handle = deps.timers.setTimer(tick, deps.intervalMs);
  };

  const tick = (): void => {
    handle = undefined;
    if (stopped) return;
    // Both outcomes reschedule, so an unexpected throw cannot end the schedule. A synchronous
    // throw from refresh is turned into a rejection too (L03-19), so it cannot escape tick().
    let run: Promise<EpicRefreshResult>;
    try {
      run = deps.refresh();
    } catch (error) {
      run = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    run.then(scheduleNext, scheduleNext);
  };

  tick();

  return {
    stop: () => {
      stopped = true;
      if (handle !== undefined) {
        deps.timers.clearTimer(handle);
        handle = undefined;
      }
    },
  };
}
