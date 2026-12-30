import { describe, expect, it, vi } from 'vitest';
import type { SupplierCheck } from '../domain/supplier-check';
import type { SupplierRefreshResult } from '../suppliers/refresh-supplier';
import { FreeOfferRefreshScheduler } from './free-offer-refresh.scheduler';

const NOW = new Date('2026-12-29T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

function setup(over: { last?: Partial<SupplierCheck>; active?: boolean; maintenance?: boolean; result?: SupplierRefreshResult } = {}) {
  const last = over.last && { supplier: 'epic', lastAttemptAt: NOW, lastSuccessAt: null, lastFailure: null, ...over.last };
  const refresh = vi.fn(() => Promise.resolve<SupplierRefreshResult>(over.result ?? { status: 'ok', stored: 2 }));
  const record = vi.fn(() => Promise.resolve());
  const done = vi.fn();
  const scheduler = new FreeOfferRefreshScheduler({
    supplier: 'epic',
    prisma: { appInstallation: { findUnique: () => Promise.resolve({ active: over.active ?? true }) } } as never,
    maintenance: { current: () => (over.maintenance ? {} : null), beginWork: () => done } as never,
    checks: { find: () => Promise.resolve(last ?? null), record },
    refresh,
  });
  return { scheduler, refresh, record, done };
}

describe('FreeOfferRefreshScheduler', () => {
  it('reads a store never read before and records the success', async () => {
    const { scheduler, record, done } = setup();
    await scheduler.run(NOW);
    expect(record).toHaveBeenCalledWith('epic', NOW, null);
    expect(done).toHaveBeenCalledOnce();
  });

  it('records why the store could not be read', async () => {
    const { scheduler, record } = setup({ result: { status: 'unavailable', reason: 'network' } });
    await scheduler.run(NOW);
    expect(record).toHaveBeenCalledWith('epic', NOW, 'network');
  });

  it.each([
    ['waits six hours after a success', { lastAttemptAt: hoursAgo(5) }, 0],
    ['reads again after six hours', { lastAttemptAt: hoursAgo(6) }, 1],
    ['waits an hour after a failure', { lastAttemptAt: hoursAgo(0.5), lastFailure: 'network' as const }, 0],
    ['tries again an hour after a failure', { lastAttemptAt: hoursAgo(1), lastFailure: 'network' as const }, 1],
  ])('%s', async (_case, last, reads) => {
    const { scheduler, refresh } = setup({ last });
    await scheduler.run(NOW);
    expect(refresh).toHaveBeenCalledTimes(reads);
  });

  it.each([
    ['while the application is switched off', { active: false }],
    ['during maintenance', { maintenance: true }],
  ])('reads nothing %s', async (_case, over) => {
    const { scheduler, refresh } = setup(over);
    await scheduler.run(NOW);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not overlap a slow read', async () => {
    const { scheduler, refresh } = setup();
    await Promise.all([scheduler.run(NOW), scheduler.run(NOW)]);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
