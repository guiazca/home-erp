import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { schedulerTick } from './scheduler';
import { Store } from './state';

const store = (lastScheduledSlot: string) =>
  new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'sched-')), {
    destinationId: 'default',
    schedule: { kind: 'daily', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 4 },
    lastScheduledSlot,
  });

/** Local time, as the schedule is expressed. */
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0, 0, 0);

describe('schedulerTick', () => {
  // QA-001 BKP-004: one backup per missed slot pushed every earlier set out of retention.
  it('runs once for all the slots missed while the service was stopped', () => {
    const s = store(at(1, 3).toISOString());
    const startBackup = vi.fn();
    const now = at(13, 12);
    for (let tick = 0; tick < 30; tick++) schedulerTick(s, { startBackup }, (x) => x, now);
    expect(startBackup).toHaveBeenCalledTimes(1);
    expect(s.config.lastScheduledSlot).toBe(at(13, 3).toISOString());
  });

  it('then waits for the next slot', () => {
    const s = store(at(1, 3).toISOString());
    const startBackup = vi.fn();
    schedulerTick(s, { startBackup }, (x) => x, at(13, 12));
    schedulerTick(s, { startBackup }, (x) => x, at(14, 2));
    expect(startBackup).toHaveBeenCalledTimes(1);
    schedulerTick(s, { startBackup }, (x) => x, at(14, 3));
    expect(startBackup).toHaveBeenCalledTimes(2);
  });

  // A clock that jumps forward and is then corrected must not silence the schedule
  // until real time catches up with the stored slot.
  it('keeps scheduling after the clock was ahead and went back', () => {
    const s = store(at(25, 3).toISOString());
    const startBackup = vi.fn();
    schedulerTick(s, { startBackup }, (x) => x, at(10, 12));
    expect(startBackup).not.toHaveBeenCalled();
    schedulerTick(s, { startBackup }, (x) => x, at(11, 3));
    expect(startBackup).toHaveBeenCalledTimes(1);
  });

  it('records a skipped run when the backup cannot start, without retrying every tick', () => {
    const s = store(at(1, 3).toISOString());
    const startBackup = vi.fn(() => {
      throw new Error('busy');
    });
    for (let tick = 0; tick < 5; tick++) schedulerTick(s, { startBackup }, (x) => x, at(5, 12));
    expect(s.jobs.filter((j) => j.status === 'skipped')).toHaveLength(1);
  });
});
