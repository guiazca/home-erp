import { describe, expect, it } from 'vitest';
import { compareDaily, normalizeBill, yearTotals, type SeriesBill } from './consumption-series';

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Synthetic water bill: 31 days, 62 m³, 80.00 total of which 10.00 taxes and 5.00 other. */
function water(id: string, over: Partial<SeriesBill> = {}): SeriesBill {
  return {
    id,
    periodStart: day('2026-10-01'),
    periodEnd: day('2026-10-31'),
    totalAmount: '80.00',
    currency: 'EUR',
    consumption: '62',
    consumptionUnit: 'm3',
    readingKind: 'ACTUAL',
    lines: [
      { lineType: 'ENERGY', amount: '65.00' },
      { lineType: 'TAX', amount: '10.00' },
      { lineType: 'OTHER', amount: '5.00' },
    ],
    ...over,
  };
}

describe('normalizeBill', () => {
  it('normalises per day, counting both ends of the period', () => {
    const n = normalizeBill(water('a'));
    expect(n.periodDays).toBe(31);
    expect(n.dailyConsumption).toBe((62 / 31).toFixed(6));
    expect(n.dailyAmount).toBe((80 / 31).toFixed(6));
  });

  it('separates the consumption charge from taxes and other charges', () => {
    const n = normalizeBill(water('a'));
    expect(n.taxAmount).toBe('10.000000');
    expect(n.consumptionCharge).toBe('65.000000');
    expect(n.unitPriceNet).toBe((65 / 62).toFixed(6));
  });

  it('leaves tariff fields empty when the bill has no lines, instead of inventing them', () => {
    const n = normalizeBill(water('a', { lines: [] }));
    expect(n.taxAmount).toBeNull();
    expect(n.consumptionCharge).toBeNull();
    expect(n.unitPriceNet).toBeNull();
    expect(n.dailyConsumption).not.toBeNull();
  });

  it('has no daily consumption without a positive consumption', () => {
    expect(normalizeBill(water('a', { consumption: null })).dailyConsumption).toBeNull();
    expect(normalizeBill(water('a', { consumption: '0' })).dailyConsumption).toBeNull();
  });
});

describe('compareDaily', () => {
  it('concludes a change per day when both readings are actual', () => {
    const from = normalizeBill(water('a'));
    const to = normalizeBill(water('b', { consumption: '93', periodStart: day('2026-11-01'), periodEnd: day('2026-11-30') }));
    const c = compareDaily(from, to);
    // 93/30 vs 62/31: 3.1 vs 2.0 per day, +55%.
    expect(c).toMatchObject({ conclusive: true, reason: null, unit: 'm3' });
    expect(c.dailyChangePercent).toBe('55.00');
  });

  it('never concludes from an estimated reading, though it keeps the numbers', () => {
    const from = normalizeBill(water('a'));
    const to = normalizeBill(water('b', { readingKind: 'ESTIMATED', consumption: '93' }));
    expect(compareDaily(from, to)).toMatchObject({ conclusive: false, dailyChangePercent: null });
    expect(compareDaily(from, to).reason).toContain('estimada');
  });

  it('says it cannot conclude when the reading kind is unknown', () => {
    const from = normalizeBill(water('a', { readingKind: null }));
    const to = normalizeBill(water('b'));
    expect(compareDaily(from, to).reason).toContain('desconhecido');
  });

  it('refuses to compare different units or currencies', () => {
    const from = normalizeBill(water('a'));
    expect(compareDaily(from, normalizeBill(water('b', { consumptionUnit: 'kWh' })))).toMatchObject({ conclusive: false });
    expect(compareDaily(from, normalizeBill(water('b', { currency: 'USD' })))).toMatchObject({ conclusive: false });
  });

  it('says so when a bill has no consumption to compare', () => {
    const from = normalizeBill(water('a'));
    expect(compareDaily(from, normalizeBill(water('b', { consumption: null }))).reason).toContain('Sem consumo');
  });
});

describe('yearTotals', () => {
  it('sums per year and unit, never mixing units, and reports coverage and reading kinds', () => {
    const rows = [
      normalizeBill(water('a')),
      normalizeBill(
        water('b', { periodStart: day('2026-11-01'), periodEnd: day('2026-11-30'), readingKind: 'ESTIMATED', consumption: '30' }),
      ),
      normalizeBill(
        water('c', {
          consumptionUnit: 'kWh',
          consumption: '120',
          readingKind: null,
          periodStart: day('2026-11-01'),
          periodEnd: day('2026-11-30'),
        }),
      ),
    ];
    const totals = yearTotals(rows);
    const water2026 = totals.find((t) => t.unit === 'm3');
    const power2026 = totals.find((t) => t.unit === 'kWh');
    expect(totals).toHaveLength(2);
    expect(water2026).toMatchObject({
      year: 2026,
      unit: 'm3',
      bills: 2,
      coveredDays: 61,
      consumption: '92.000000',
      amount: '160.000000',
      actualBills: 1,
      estimatedBills: 1,
      unknownBills: 0,
    });
    expect(power2026).toMatchObject({ unit: 'kWh', bills: 1, consumption: '120.000000', unknownBills: 1 });
  });

  it('never adds amounts in different currencies, even when the unit is the same (senior review, 01b FIN-36)', () => {
    const totals = yearTotals([
      normalizeBill(water('eur', { currency: 'EUR', totalAmount: '80.00' })),
      normalizeBill(water('brl', { currency: 'BRL', totalAmount: '400.00' })),
    ]);
    expect(totals).toHaveLength(2);
    expect(totals.map((t) => [t.currency, t.amount]).sort()).toEqual([
      ['BRL', '400.000000'],
      ['EUR', '80.000000'],
    ]);
  });

  it('is empty for no bills', () => {
    expect(yearTotals([])).toEqual([]);
  });
});
