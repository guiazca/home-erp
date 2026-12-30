import { describe, expect, it } from 'vitest';
import { applyReportingRates, convertAmount, pickRate, type RateRow } from './rate-policy';
import { Prisma } from '@prisma/client';

const rate = (id: string, ref: string, value: string, created = '2026-11-01T00:00:00Z', from = 'BRL'): RateRow => ({
  id,
  fromCurrency: from,
  toCurrency: 'EUR',
  rate: value,
  referenceDate: new Date(ref),
  source: 'synthetic test source',
  createdAt: new Date(created),
});

describe('pickRate', () => {
  const rates = [rate('a', '2026-10-01', '0.16'), rate('b', '2026-10-20', '0.17')];

  it('uses the latest rate not after the movement date', () => {
    expect(pickRate(rates, 'BRL', 'EUR', new Date('2026-10-25'))?.id).toBe('b');
    expect(pickRate(rates, 'BRL', 'EUR', new Date('2026-10-10'))?.id).toBe('a');
  });

  it('never uses a rate dated after the movement', () => {
    expect(pickRate(rates, 'BRL', 'EUR', new Date('2026-09-30'))).toBeNull();
  });

  it('a rate of an earlier day written later does not replace the rate of the latest day', () => {
    const r = [
      rate('latest', '2026-10-20', '0.17', '2026-10-20T00:00:00Z'),
      rate('late-entry', '2026-10-01', '0.16', '2026-10-25T00:00:00Z'),
    ];
    expect(pickRate(r, 'BRL', 'EUR', new Date('2026-10-26'))?.id).toBe('latest');
  });

  it('ignores rates older than 31 days', () => {
    expect(pickRate(rates, 'BRL', 'EUR', new Date('2026-11-20'))?.id).toBe('b');
    expect(pickRate(rates, 'BRL', 'EUR', new Date('2026-12-25'))).toBeNull();
  });

  it('does not invert or chain rates', () => {
    expect(pickRate([rate('x', '2026-10-01', '6.2', undefined, 'EUR')], 'BRL', 'EUR', new Date('2026-10-02'))).toBeNull();
  });

  it('prefers the later correction for the same reference date', () => {
    const r = [rate('old', '2026-10-01', '0.16', '2026-10-02T00:00:00Z'), rate('new', '2026-10-01', '0.15', '2026-10-03T00:00:00Z')];
    expect(pickRate(r, 'BRL', 'EUR', new Date('2026-10-05'))?.id).toBe('new');
  });
});

describe('applyReportingRates', () => {
  const tx = (date: string, currency: string, baseAmount: string | null = null) => ({
    date: new Date(date),
    postings: [{ amount: '100.00', currency, baseAmount }],
  });

  it('converts only where a valid rate exists and reports the rate used', () => {
    const { transactions, usage } = applyReportingRates(
      [tx('2026-10-25', 'BRL'), tx('2026-09-01', 'BRL'), tx('2026-10-25', 'EUR')],
      [rate('b', '2026-10-20', '0.17')],
      'EUR',
    );
    expect(new Prisma.Decimal(transactions[0]!.postings[0]!.baseAmount!).toFixed(6)).toBe('17.000000');
    expect(transactions[1]!.postings[0]!.baseAmount).toBeNull();
    expect(transactions[2]!.postings[0]!.baseAmount).toBeNull();
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ rate: '0.17', movements: 1, referenceDate: '2026-10-20' });
  });

  it('discloses every rate used by a movement, not only the last one (senior review 02 L1-05)', () => {
    const usd = rate('usd', '2026-10-20', '0.92', '2026-11-01T00:00:00Z', 'USD');
    const brl = rate('brl', '2026-10-20', '0.17');
    const twoCurrencies = {
      date: new Date('2026-10-25'),
      postings: [
        { amount: '100.00', currency: 'BRL', baseAmount: null },
        { amount: '50.00', currency: 'USD', baseAmount: null },
      ],
    };
    const { usage } = applyReportingRates([twoCurrencies], [brl, usd], 'EUR');
    expect(usage.map((u) => u.fromCurrency).sort()).toEqual(['BRL', 'USD']);
    expect(usage.every((u) => u.movements === 1)).toBe(true);
  });

  it('keeps an existing base amount', () => {
    const { transactions, usage } = applyReportingRates([tx('2026-10-25', 'BRL', '99.00')], [rate('b', '2026-10-20', '0.17')], 'EUR');
    expect(new Prisma.Decimal(transactions[0]!.postings[0]!.baseAmount!).toFixed(6)).toBe('99.000000');
    expect(usage).toEqual([]);
  });

  it('converts with decimal arithmetic', () => {
    expect(convertAmount('0.10', '3')).toBe('0.300000');
  });
});
