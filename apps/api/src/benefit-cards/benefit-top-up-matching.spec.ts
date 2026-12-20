import { describe, expect, it } from 'vitest';
import { matchTopUps, TOP_UP_MATCH_WINDOW_DAYS } from './benefit-top-up-matching';

const topUp = (overrides: Partial<{ id: string; date: string; amount: string; currency: string }> = {}) => ({
  id: 'top-1',
  date: '2026-12-10',
  amount: '180.00',
  currency: 'EUR',
  ...overrides,
});

const outflow = (overrides: Partial<{ transactionId: string; date: string; amount: string; currency: string; alreadyLoadsCard: boolean }> = {}) => ({
  transactionId: 'bank-1',
  date: '2026-12-10',
  amount: '180.00',
  currency: 'EUR',
  alreadyLoadsCard: false,
  ...overrides,
});

describe('matchTopUps', () => {
  it('returns no suggestions when no bank movement exists (employer-funded load is normal)', () => {
    const [result] = matchTopUps([topUp()], []);
    expect(result).toEqual({ topUpId: 'top-1', suggestions: [] });
  });

  it('flags a bank transfer that already loaded the card as a duplicate risk', () => {
    const [result] = matchTopUps([topUp()], [outflow({ alreadyLoadsCard: true })]);
    expect(result!.suggestions).toEqual([
      { transactionId: 'bank-1', kind: 'SAME_LOAD_AS_TRANSFER', daysApart: 0 },
    ]);
  });

  it('suggests a bank outflow without card link as possible source, never as a link', () => {
    const [result] = matchTopUps([topUp()], [outflow()]);
    expect(result!.suggestions[0]!.kind).toBe('POSSIBLE_BANK_SOURCE');
  });

  it('compares amounts exactly to the cent, with no float rounding', () => {
    // 0.1 + 0.2 style errors must not create or hide a match.
    const result = matchTopUps(
      [topUp({ amount: '0.30' })],
      [outflow({ amount: '0.29' }), outflow({ transactionId: 'bank-2', amount: '0.30' })],
    );
    expect(result[0]!.suggestions.map((s) => s.transactionId)).toEqual(['bank-2']);
  });

  it('accepts a difference of exactly the window and rejects one more day', () => {
    const inside = matchTopUps(
      [topUp({ date: '2026-12-10' })],
      [outflow({ date: `2026-12-${String(10 + TOP_UP_MATCH_WINDOW_DAYS).padStart(2, '0')}` })],
    );
    expect(inside[0]!.suggestions).toHaveLength(1);

    const outside = matchTopUps(
      [topUp({ date: '2026-12-10' })],
      [outflow({ date: `2026-12-${String(10 + TOP_UP_MATCH_WINDOW_DAYS + 1).padStart(2, '0')}` })],
    );
    expect(outside[0]!.suggestions).toEqual([]);
  });

  it('works across a year boundary', () => {
    const [result] = matchTopUps(
      [topUp({ date: '2026-12-31' })],
      [outflow({ date: '2027-01-02' })],
    );
    expect(result!.suggestions[0]!.daysApart).toBe(2);
  });

  it('never matches across currencies', () => {
    const [result] = matchTopUps([topUp({ currency: 'EUR' })], [outflow({ currency: 'BRL' })]);
    expect(result!.suggestions).toEqual([]);
  });

  it('orders by closest day, then by transaction id', () => {
    const [result] = matchTopUps(
      [topUp({ date: '2026-12-10' })],
      [
        outflow({ transactionId: 'b', date: '2026-12-12' }),
        outflow({ transactionId: 'c', date: '2026-12-09' }),
        outflow({ transactionId: 'a', date: '2026-12-12' }),
      ],
    );
    expect(result!.suggestions.map((s) => s.transactionId)).toEqual(['c', 'a', 'b']);
  });

  it('rejects impossible civil dates instead of normalising them', () => {
    expect(() => matchTopUps([topUp({ date: '2026-02-30' })], [])).toThrow('Data inválida');
    expect(() => matchTopUps([topUp()], [outflow({ date: '2026-13-01' })])).toThrow('Data inválida');
  });

  it('rejects an invalid window', () => {
    expect(() => matchTopUps([], [], -1)).toThrow();
    expect(() => matchTopUps([], [], 1.5)).toThrow();
  });
});
