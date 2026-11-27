import { latestDueSlot } from './schedule';
import type { JobManager } from './jobs';
import type { Store } from './state';

/** One scheduler tick: starts the scheduled backup that is due, if any. */
export function schedulerTick(store: Store, jobs: Pick<JobManager, 'startBackup'>, sanitize: (s: string) => string, now: Date): void {
  const c = store.config;
  // A stored slot ahead of the clock means the clock went back: start again from
  // now, or nothing would be scheduled until real time reached that slot.
  if (c.lastScheduledSlot && new Date(c.lastScheduledSlot).getTime() > now.getTime()) {
    store.setConfig({ ...c, lastScheduledSlot: now.toISOString() });
    return;
  }
  const slot = latestDueSlot(c.schedule, c.lastScheduledSlot ? new Date(c.lastScheduledSlot) : now, now);
  if (!slot) return;
  store.setConfig({ ...c, lastScheduledSlot: slot.toISOString() });
  try {
    jobs.startBackup('schedule');
  } catch (e) {
    store.createJob({
      kind: 'backup',
      trigger: 'schedule',
      destinationId: c.destinationId,
      status: 'skipped',
      error: sanitize(e instanceof Error ? e.message : String(e)),
    });
  }
}
