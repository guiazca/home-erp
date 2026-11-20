import { describe, expect, it } from 'vitest';
import { findTransferCandidates, isPairable, type PairItem } from './transfer-pairing';

const item = (id: string, account: string, date: string, amount: string, currency = 'EUR'): PairItem => ({
  transactionId: id,
  accountId: account,
  accountName: account,
  date: new Date(date),
  amount,
  currency,
  description: `desc ${id}`,
});

describe('findTransferCandidates (same currency)', () => {
  it('pairs a clear debit/credit between different accounts within 3 days', () => {
    const r = findTransferCandidates([item('d', 'A', '2026-10-10', '-200.00'), item('c', 'B', '2026-10-12', '200.00')]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ crossCurrency: false, ambiguous: false });
  });

  it('never pairs the same account, equal signs, different amounts or distant dates', () => {
    expect(findTransferCandidates([item('d', 'A', '2026-10-10', '-200'), item('c', 'A', '2026-10-10', '200')])).toEqual([]);
    expect(findTransferCandidates([item('d', 'A', '2026-10-10', '-200'), item('c', 'B', '2026-10-10', '199.99')])).toEqual([]);
    expect(findTransferCandidates([item('d', 'A', '2026-10-10', '-200'), item('c', 'B', '2026-10-14', '200')])).toEqual([]);
    expect(findTransferCandidates([item('a', 'A', '2026-10-10', '200'), item('b', 'B', '2026-10-10', '200')])).toEqual([]);
  });

  it('flags ambiguity when one debit has two possible credits', () => {
    const r = findTransferCandidates([
      item('d', 'A', '2026-10-10', '-50'),
      item('c1', 'B', '2026-10-10', '50'),
      item('c2', 'C', '2026-10-11', '50'),
    ]);
    expect(r).toHaveLength(2);
    expect(r.every((p) => p.ambiguous)).toBe(true);
  });
});

describe('findTransferCandidates (BRL/EUR)', () => {
  const rateFor = (from: string, to: string) => (from === 'BRL' && to === 'EUR' ? '0.16' : null);
  const brl = item('d', 'BB', '2026-10-10', '-1000.00', 'BRL');

  it('does not require equal nominal amounts; uses the implied effective rate', () => {
    const r = findTransferCandidates([brl, item('c', 'MIL', '2026-10-13', '158.00', 'EUR')], rateFor);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ crossCurrency: true, ambiguous: false });
    expect(Number(r[0]!.impliedRate)).toBeCloseTo(0.158, 6);
  });

  it('is not proposed without a reporting rate (rates are never invented)', () => {
    expect(findTransferCandidates([brl, item('c', 'MIL', '2026-10-13', '158.00', 'EUR')])).toEqual([]);
  });

  it('rejects an implied rate far from the reference (more than 10%)', () => {
    expect(findTransferCandidates([brl, item('c', 'MIL', '2026-10-13', '100.00', 'EUR')], rateFor)).toEqual([]);
  });

  it('allows up to 5 days but not more', () => {
    expect(isPairable(brl, item('c', 'MIL', '2026-10-15', '158', 'EUR'), rateFor)).toBe(true);
    expect(isPairable(brl, item('c', 'MIL', '2026-10-16', '158', 'EUR'), rateFor)).toBe(false);
  });
});
