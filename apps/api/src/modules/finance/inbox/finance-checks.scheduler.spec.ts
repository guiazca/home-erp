import { describe, expect, it, vi } from 'vitest';
import { FinanceChecksScheduler } from './finance-checks.scheduler';

// 10:00 in Lisbon on 10 January 2027.
const DAY_ONE = new Date('2027-01-10T10:00:00Z');
const DAY_TWO = new Date('2027-01-11T10:00:00Z');

function harness(options: { active?: boolean; failed?: string[]; households?: string[]; maintenance?: boolean } = {}) {
  const runScheduledChecks = vi.fn((_householdId: string) =>
    Promise.resolve({ missingCharges: 0, contractDivergences: 0, benefitValidity: 0, failed: options.failed ?? [] }),
  );
  const done = vi.fn();
  const beginWork = vi.fn(() => done);
  const scheduler = new FinanceChecksScheduler({
    prisma: {
      household: {
        findMany: vi.fn(() => Promise.resolve((options.households ?? ['h-1']).map((id) => ({ id, timezone: 'Europe/Lisbon' })))),
      },
      appInstallation: {
        findUnique: vi.fn(() => Promise.resolve({ active: options.active ?? true })),
      },
    } as never,
    inbox: { runScheduledChecks },
    maintenance: { current: vi.fn(() => (options.maintenance ? { since: 'x', phase: 'restore' } : null)), beginWork },
  });
  return { scheduler, runScheduledChecks, beginWork, done };
}

describe('FinanceChecksScheduler', () => {
  it('runs the checks once a day for each household', async () => {
    const { scheduler, runScheduledChecks } = harness({ households: ['h-1', 'h-2'] });
    await scheduler.run(DAY_ONE);
    await scheduler.run(DAY_ONE);
    expect(runScheduledChecks.mock.calls.map((c) => c[0])).toEqual(['h-1', 'h-2']);
  });

  it('runs again on the next civil day', async () => {
    const { scheduler, runScheduledChecks } = harness();
    await scheduler.run(DAY_ONE);
    await scheduler.run(DAY_TWO);
    expect(runScheduledChecks).toHaveBeenCalledTimes(2);
  });

  it('does not mark the day done when a check failed, so it is tried again at the next tick', async () => {
    const { scheduler, runScheduledChecks } = harness({ failed: ['contract-sweep'] });
    await scheduler.run(DAY_ONE);
    await scheduler.run(DAY_ONE);
    expect(runScheduledChecks).toHaveBeenCalledTimes(2);
  });

  it('does nothing while finance is switched off', async () => {
    const { scheduler, runScheduledChecks } = harness({ active: false });
    await scheduler.run(DAY_ONE);
    expect(runScheduledChecks).not.toHaveBeenCalled();
  });

  it('does nothing during maintenance, and counts each household as work while it runs', async () => {
    const blocked = harness({ maintenance: true });
    await blocked.scheduler.run(DAY_ONE);
    expect(blocked.runScheduledChecks).not.toHaveBeenCalled();
    expect(blocked.beginWork).not.toHaveBeenCalled();

    const open = harness({ households: ['h-1', 'h-2'] });
    await open.scheduler.run(DAY_ONE);
    expect(open.beginWork).toHaveBeenCalledTimes(2);
    expect(open.done).toHaveBeenCalledTimes(2);
  });

  it('one household that breaks does not stop the next one', async () => {
    const { scheduler, runScheduledChecks } = harness({ households: ['h-1', 'h-2'] });
    runScheduledChecks.mockImplementationOnce(() => Promise.reject(new Error('boom')));
    await scheduler.run(DAY_ONE);
    expect(runScheduledChecks.mock.calls.map((c) => c[0])).toEqual(['h-1', 'h-2']);
  });
});
