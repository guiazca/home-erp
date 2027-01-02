import { describe, expect, it } from 'vitest';
import type { AlertDraft } from './alert-source';
import { InvalidAlertDraftError, planReconciliation, type StoredAlert } from './alert-plan';

const NOW = new Date('2027-01-10T08:00:00Z');
const OLD = new Date('2027-01-01T08:00:00Z');

const draft = (over: Partial<AlertDraft> = {}): AlertDraft => ({
  key: 'bill:1:2027-01-20:3',
  kind: 'BILL_DUE',
  params: { name: 'Luz', date: '2027-01-20' },
  link: '/calendario',
  ...over,
});

const stored = (over: Partial<StoredAlert> = {}): StoredAlert => ({
  id: 'a1',
  key: 'bill:1:2027-01-20:3',
  kind: 'BILL_DUE',
  userId: null,
  params: { name: 'Luz', date: '2027-01-20' },
  link: '/calendario',
  closedAt: null,
  ...over,
});

describe('planReconciliation', () => {
  it('creates an alert that is true and not stored yet, opened now', () => {
    const plan = planReconciliation([], [draft()], NOW);
    expect(plan.create).toEqual([expect.objectContaining({ key: 'bill:1:2027-01-20:3', openedAt: NOW, userId: undefined })]);
    expect(plan.update).toEqual([]);
    expect(plan.close).toEqual([]);
  });

  it('keeps the opening moment of a draft that gives one', () => {
    const plan = planReconciliation([], [draft({ occurredAt: OLD })], NOW);
    expect(plan.create[0]?.openedAt).toEqual(OLD);
  });

  it('does nothing when the stored alert already says the same', () => {
    const plan = planReconciliation([stored()], [draft()], NOW);
    expect(plan).toEqual({ create: [], update: [], close: [], clearReads: [] });
  });

  it('ignores the order of the params when comparing', () => {
    const plan = planReconciliation([stored({ params: { date: '2027-01-20', name: 'Luz' } })], [draft()], NOW);
    expect(plan.update).toEqual([]);
  });

  it('updates an open alert whose text changed, without reopening it', () => {
    const plan = planReconciliation([stored()], [draft({ params: { name: 'Luz', date: '2027-01-20', amount: '40.00' } })], NOW);
    expect(plan.update).toEqual([
      expect.objectContaining({ id: 'a1', reopened: false, params: { name: 'Luz', date: '2027-01-20', amount: '40.00' } }),
    ]);
    expect(plan.clearReads).toEqual([]);
  });

  it('closes an open alert that is no longer true', () => {
    const plan = planReconciliation([stored()], [], NOW);
    expect(plan.close).toEqual(['a1']);
  });

  it('leaves a closed alert closed when it is still not true', () => {
    const plan = planReconciliation([stored({ closedAt: OLD })], [], NOW);
    expect(plan).toEqual({ create: [], update: [], close: [], clearReads: [] });
  });

  it('reopens a closed alert that is true again, with a new opening and its reads cleared', () => {
    const plan = planReconciliation([stored({ closedAt: OLD })], [draft({ occurredAt: NOW })], NOW);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'a1', reopened: true, openedAt: NOW })]);
    expect(plan.clearReads).toEqual(['a1']);
    expect(plan.close).toEqual([]);
  });

  it('keeps the first draft when a key repeats in one collection', () => {
    const plan = planReconciliation(
      [],
      [draft({ params: { name: 'first', date: '2027-01-20' } }), draft({ params: { name: 'second', date: '2027-01-20' } })],
      NOW,
    );
    expect(plan.create).toHaveLength(1);
    expect(plan.create[0]?.params.name).toBe('first');
  });

  it('moves a stage to a new key: the old one closes and the new one opens', () => {
    const plan = planReconciliation(
      [stored({ key: 'contract:c1:notice:2027-02-01:30' })],
      [draft({ key: 'contract:c1:notice:2027-02-01:7', kind: 'CONTRACT_NOTICE', link: '/contratos' })],
      NOW,
    );
    expect(plan.close).toEqual(['a1']);
    expect(plan.create.map((c) => c.key)).toEqual(['contract:c1:notice:2027-02-01:7']);
  });

  it('records a personal alert for its person only', () => {
    const plan = planReconciliation(
      [],
      [draft({ userId: 'u-1', kind: 'GAME_FREE', key: 'game:u-1:x:none:new', link: '/jogos-gratis' })],
      NOW,
    );
    expect(plan.create[0]?.userId).toBe('u-1');
  });

  it('closes a stored personal alert when its person is no longer given', () => {
    const plan = planReconciliation([stored({ userId: 'u-1' })], [draft({ userId: 'u-2' })], NOW);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'a1', userId: 'u-2', reopened: false })]);
  });

  it.each([
    ['a kind outside the closed list', { kind: 'NOT_A_KIND' as never }],
    ['a link that is not an internal route', { link: 'https://example.com/x' }],
    ['a link that leaves the site', { link: '//example.com/x' }],
    ['a key longer than the column', { key: 'k'.repeat(301) }],
    ['an empty key', { key: '' }],
  ])('refuses the whole collection for %s, so nothing is closed on a broken source', (_what, over) => {
    expect(() => planReconciliation([stored({ key: 'other' })], [draft(), draft(over)], NOW)).toThrow(InvalidAlertDraftError);
  });
});
