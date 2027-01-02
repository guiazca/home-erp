import { describe, expect, it, vi } from 'vitest';
import { AlertCollector } from './alert-collector';
import type { AlertDraft, AlertSource, AlertCollectContext } from './alert-source';

const NOW = new Date('2027-01-10T08:00:00Z');
const draft: AlertDraft = { key: 'k', kind: 'BILL_DUE', params: {}, link: '/x' };

interface Options {
  active?: string[];
  households?: Array<{ id: string; timezone: string }>;
  maintenance?: boolean;
}

function harness(sources: AlertSource[], options: Options = {}) {
  const reconcile = vi.fn((_app: string, _household: string, _drafts: AlertDraft[], _now: Date) => Promise.resolve());
  const purgeClosedBefore = vi.fn(() => Promise.resolve(0));
  const householdFindMany = vi.fn((_args?: { where?: unknown }) =>
    Promise.resolve(options.households ?? [{ id: 'h-1', timezone: 'Europe/Lisbon' }]),
  );
  const activeFindMany = vi.fn(() => Promise.resolve((options.active ?? ['finance']).map((key) => ({ key }))));
  const current = vi.fn(() => (options.maintenance ? { since: 'x', phase: 'restore' } : null));
  const done = vi.fn();
  const beginWork = vi.fn(() => done);

  const collector = new AlertCollector(
    { household: { findMany: householdFindMany }, appInstallation: { findMany: activeFindMany } } as never,
    { all: () => sources },
    { reconcile, purgeClosedBefore },
    { current, beginWork },
  );
  return { collector, reconcile, purgeClosedBefore, current, beginWork, done, householdFindMany, activeFindMany };
}

function source(app: string, outcome: AlertDraft[] | Error) {
  const collect = vi.fn((_ctx: AlertCollectContext) => {
    if (outcome instanceof Error) return Promise.reject(outcome);
    return Promise.resolve(outcome);
  });
  return { app, collect } satisfies AlertSource & { collect: typeof collect };
}

describe('AlertCollector', () => {
  it('reconciles each active source for the household, with the current time', async () => {
    const finance = source('finance', [draft]);
    const { collector, reconcile } = harness([finance]);
    await collector.run(NOW);
    expect(finance.collect).toHaveBeenCalledWith(expect.objectContaining({ householdId: 'h-1', now: NOW }));
    expect(reconcile).toHaveBeenCalledWith('finance', 'h-1', [draft], NOW);
  });

  it('does not ask or close anything for an application that is switched off', async () => {
    const mail = source('mail', [draft]);
    const { collector, reconcile } = harness([mail], { active: ['finance'] });
    await collector.run(NOW);
    expect(mail.collect).not.toHaveBeenCalled();
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('a source that fails closes nothing and the others still run', async () => {
    const broken = source('finance', new Error('database down'));
    const other = source('price-tracking', [draft]);
    const { collector, reconcile } = harness([broken, other], { active: ['finance', 'price-tracking'] });
    await collector.run(NOW);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledWith('price-tracking', 'h-1', [draft], NOW);
  });

  it('does nothing during maintenance', async () => {
    const finance = source('finance', [draft]);
    const { collector, reconcile, beginWork } = harness([finance], { maintenance: true });
    await collector.run(NOW);
    expect(finance.collect).not.toHaveBeenCalled();
    expect(reconcile).not.toHaveBeenCalled();
    expect(beginWork).not.toHaveBeenCalled();
  });

  it('counts each household as work, and releases the count even when a source fails', async () => {
    const finance = source('finance', new Error('boom'));
    const { collector, beginWork, done } = harness([finance], {
      households: [
        { id: 'h-1', timezone: 'Europe/Lisbon' },
        { id: 'h-2', timezone: 'Europe/Lisbon' },
      ],
    });
    await collector.run(NOW);
    // Two households, and the purge at the end: each is one unit of work.
    expect(beginWork).toHaveBeenCalledTimes(3);
    expect(done).toHaveBeenCalledTimes(3);
  });

  it('keeps each household apart: each is asked on its own', async () => {
    const finance = source('finance', []);
    const { collector, reconcile } = harness([finance], {
      households: [
        { id: 'h-1', timezone: 'Europe/Lisbon' },
        { id: 'h-2', timezone: 'Europe/Lisbon' },
      ],
    });
    await collector.run(NOW);
    const asked = finance.collect.mock.calls.map((call) => call[0].householdId);
    expect(asked).toEqual(['h-1', 'h-2']);
    expect(reconcile.mock.calls.map((call) => call[1])).toEqual(['h-1', 'h-2']);
  });

  it('reads the active applications once for the whole pass, and can be narrowed to some households', async () => {
    const { collector, householdFindMany, activeFindMany } = harness([source('finance', [])], {
      households: [
        { id: 'h-1', timezone: 'Europe/Lisbon' },
        { id: 'h-2', timezone: 'Europe/Lisbon' },
      ],
    });
    await collector.run(NOW);
    expect(activeFindMany).toHaveBeenCalledTimes(1);
    expect(householdFindMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: undefined }));
    await collector.run(NOW, ['h-2']);
    expect(householdFindMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: { in: ['h-2'] } } }));
  });

  it('does not overlap: a second run while the first is going does nothing', async () => {
    let release: () => void = () => undefined;
    const slow = source('finance', []);
    slow.collect.mockImplementation(
      () =>
        new Promise<AlertDraft[]>((resolve) => {
          release = () => resolve([]);
        }),
    );
    const { collector } = harness([slow]);
    const first = collector.run(NOW);
    await vi.waitFor(() => expect(slow.collect).toHaveBeenCalledTimes(1));
    await collector.run(NOW);
    expect(slow.collect).toHaveBeenCalledTimes(1);
    release();
    await first;
  });

  it('does not purge during maintenance, even with no household to ask', async () => {
    const { collector, purgeClosedBefore, beginWork } = harness([], { maintenance: true, households: [] });
    await collector.run(NOW);
    expect(purgeClosedBefore).not.toHaveBeenCalled();
    expect(beginWork).not.toHaveBeenCalled();
  });

  it('counts the purge as work, and releases the count when it fails', async () => {
    const { collector, purgeClosedBefore, beginWork, done } = harness([], { households: [] });
    purgeClosedBefore.mockRejectedValueOnce(new Error('database down'));
    await collector.run(NOW);
    expect(beginWork).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('forgets closed alerts older than 90 days', async () => {
    const { collector, purgeClosedBefore } = harness([]);
    await collector.run(NOW);
    expect(purgeClosedBefore).toHaveBeenCalledWith(new Date(NOW.getTime() - 90 * 86_400_000));
  });
});
