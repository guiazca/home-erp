/** Normalised consumption history against real PostgreSQL (issue #285). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';

const { prisma } = connect();
const providers = new ProvidersService(prisma);
const bills = new BillsService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: 'Águas Ficticias', serviceType: 'water' });
  const water = (
    periodStart: string,
    periodEnd: string,
    consumption: string | null,
    totalAmount: string,
    extra: Record<string, unknown> = {},
  ) =>
    bills.create(H.householdId, {
      providerId: provider.id,
      currency: 'EUR',
      totalAmount,
      periodStart: day(periodStart),
      periodEnd: day(periodEnd),
      issueDate: day(periodEnd),
      dueDate: day(periodEnd),
      consumption: consumption ?? undefined,
      consumptionUnit: consumption ? 'm3' : undefined,
      ...extra,
    } as Parameters<BillsService['create']>[1]);
  return { ...H, providerId: provider.id, water };
}

const oct = {
  lines: [
    { description: 'Água', lineType: 'ENERGY', amount: '65.00' },
    { description: 'IVA', lineType: 'TAX', amount: '10.00' },
    { description: 'Taxa de saneamento', lineType: 'OTHER', amount: '5.00' },
  ],
};
const nov = {
  lines: [
    { description: 'Água', lineType: 'ENERGY', amount: '80.00' },
    { description: 'IVA', lineType: 'TAX', amount: '12.00' },
    { description: 'Taxa de saneamento', lineType: 'OTHER', amount: '4.00' },
  ],
};

describe('normalised consumption history', () => {
  it('normalises per day, separates taxes from consumption, and concludes only from two actual readings', async () => {
    const S = await setup('CONS-ACTUAL');
    await S.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL', ...oct });
    await S.water('2026-11-01', '2026-11-30', '93', '96.00', { readingKind: 'ACTUAL', ...nov });

    const series = await bills.consumptionSeries(S.householdId, S.providerId);

    expect(series.truncated).toBe(false);
    expect(series.bills).toHaveLength(2);
    expect(series.bills[0]).toMatchObject({
      periodDays: 31,
      unit: 'm3',
      readingKind: 'ACTUAL',
      taxAmount: '10.000000',
      consumptionCharge: '65.000000',
    });
    expect(series.bills[0]!.dailyConsumption).toBe((62 / 31).toFixed(6));
    expect(series.comparisons).toHaveLength(1);
    // 93/30 − 62/31 over 62/31: +55% per day, although November is 50% more m³ in total.
    expect(series.comparisons[0]).toMatchObject({ conclusive: true, dailyChangePercent: '55.00', reason: null, unit: 'm3' });
  });

  it('says it cannot conclude from an estimated reading, and from an unknown one, but keeps the numbers', async () => {
    const S = await setup('CONS-ESTIMATED');
    await S.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL', ...oct });
    await S.water('2026-11-01', '2026-11-30', '90', '90.00', { readingKind: 'ESTIMATED' });
    await S.water('2026-12-01', '2026-12-31', '100', '100.00');

    const series = await bills.consumptionSeries(S.householdId, S.providerId);

    expect(series.bills.map((b) => b.readingKind)).toEqual(['ACTUAL', 'ESTIMATED', null]);
    expect(series.bills[1]!.dailyConsumption).not.toBeNull();
    expect(series.comparisons[0]).toMatchObject({ conclusive: false, dailyChangePercent: null });
    expect(series.comparisons[0]!.reason).toContain('estimada');
    expect(series.comparisons[1]).toMatchObject({ conclusive: false, dailyChangePercent: null });
    expect(series.comparisons[1]!.reason).toContain('desconhecido');
  });

  it('never compares different units, even when they sit next to each other', async () => {
    const S = await setup('CONS-UNITS');
    await S.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL' });
    await S.water('2026-11-01', '2026-11-30', '300', '90.00', { readingKind: 'ACTUAL', consumptionUnit: 'kWh' } as never);

    const series = await bills.consumptionSeries(S.householdId, S.providerId);

    expect(series.comparisons).toEqual([]);
    expect(series.years.map((y) => y.unit).sort()).toEqual(['kWh', 'm3']);
  });

  it('totals per year and unit, reports covered days and reading kinds, and leaves credits out', async () => {
    const S = await setup('CONS-YEARS');
    await S.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL' });
    await S.water('2026-11-01', '2026-11-30', '93', '96.00', { readingKind: 'ESTIMATED' });
    await S.water('2026-11-15', '2026-11-30', '10', '-12.00', { readingKind: 'ACTUAL' }); // credit note

    const series = await bills.consumptionSeries(S.householdId, S.providerId);
    const water2026 = series.years.find((y) => y.year === 2026 && y.unit === 'm3')!;

    expect(series.bills).toHaveLength(2);
    expect(water2026).toMatchObject({
      bills: 2,
      coveredDays: 61,
      consumption: '155.000000',
      amount: '176.000000',
      actualBills: 1,
      estimatedBills: 1,
      unknownBills: 0,
    });
  });

  it('also carries the normalised fields in the history rows', async () => {
    const S = await setup('CONS-HISTORY');
    await S.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL', ...oct });

    const [row] = await bills.history(S.householdId, S.providerId);

    expect(row).toMatchObject({ periodDays: 31, readingKind: 'ACTUAL', taxAmount: '10.000000', consumptionCharge: '65.000000' });
    expect(row!.dailyAmount).toBe((80 / 31).toFixed(6));
  });

  it('keeps households apart: another household sees an empty series for the same provider', async () => {
    const owner = await setup('CONS-OWNER');
    await owner.water('2026-10-01', '2026-10-31', '62', '80.00', { readingKind: 'ACTUAL', ...oct });
    const intruder = await makeHousehold(prisma, 'CONS-INTRUDER');

    const series = await bills.consumptionSeries(intruder.householdId, owner.providerId);

    expect(series).toEqual({ truncated: false, bills: [], years: [], comparisons: [] });
  });
});
