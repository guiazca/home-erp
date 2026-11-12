import { describe, expect, it } from 'vitest';
import { pickLinkCandidate } from './reconciliation';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('pickLinkCandidate', () => {
  it('returns null without candidates', () => {
    expect(pickLinkCandidate(d('2026-03-10'), [])).toBeNull();
  });

  it('picks the closest candidate within the window', () => {
    const r = pickLinkCandidate(d('2026-03-10'), [
      { transactionId: 'a', date: d('2026-03-12') },
      { transactionId: 'b', date: d('2026-03-11') },
    ]);
    expect(r).toEqual({ transactionId: 'b', daysApart: 1, ambiguous: false });
  });

  it('ignores candidates beyond two days', () => {
    expect(
      pickLinkCandidate(d('2026-03-10'), [{ transactionId: 'a', date: d('2026-03-13') }]),
    ).toBeNull();
  });

  it('flags ties as ambiguous so the user must choose', () => {
    const r = pickLinkCandidate(d('2026-03-10'), [
      { transactionId: 'a', date: d('2026-03-09') },
      { transactionId: 'b', date: d('2026-03-11') },
    ]);
    expect(r?.ambiguous).toBe(true);
  });
});
