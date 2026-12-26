/**
 * A bill without lines is not decomposed: nothing is attributed to the tariff
 * (DOM-008, DE-13). Real PostgreSQL, synthetic data only.
 */
import { NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const bills = new BillsService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world() {
  const { householdId: h } = await makeHousehold(prisma, 'DOM-008');
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const bill = async (
    periodEnd: string,
    total: string,
    withLines: boolean,
    { consumption = '100', lines }: { consumption?: string | null; lines?: Array<{ lineType: string; amount: string }> } = {},
  ) => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: h,
        providerId,
        periodStart: day(`${periodEnd.slice(0, 7)}-01`),
        periodEnd: day(periodEnd),
        issueDate: day(periodEnd),
        dueDate: day(periodEnd),
        totalAmount: total,
        currency: 'EUR',
        consumption,
        consumptionUnit: 'kWh',
      },
    });
    if (lines) {
      for (const l of lines) {
        await prisma.billLine.create({
          data: { id: newId(), billId: id, description: l.lineType, lineType: l.lineType, amount: l.amount, currency: 'EUR' },
        });
      }
    } else if (withLines) {
      await prisma.billLine.create({
        data: { id: newId(), billId: id, description: 'Energia', lineType: 'ENERGY', amount: total, currency: 'EUR' },
      });
    }
    return id;
  };
  return { h, bill };
}

const NO_EFFECTS = { consumptionEffect: null, priceEffect: null, taxEffect: null, unexplained: null };

describe('variance of bills without lines (DOM-008)', () => {
  it.each([
    ['neither bill has lines', false, false],
    ['only the previous bill has lines', true, false],
    ['only the current bill has lines', false, true],
  ])('%s: no decomposition', async (_label, previousLines, currentLines) => {
    const w = await world();
    await w.bill('2026-09-30', '20.00', previousLines);
    const current = await w.bill('2026-10-31', '50.00', currentLines);
    const variance = await bills.compareBills(w.h, current);
    expect(variance).toMatchObject({ ...NO_EFFECTS, totalDelta: '30.000000', consumptionDelta: '0.000000' });
    expect(variance.narrative).toContain('Sem decomposição');
    expect(variance.narrative).not.toMatch(/tarifa mais|leituras de contador/);
  });

  it('both bills with lines are still decomposed', async () => {
    const w = await world();
    await w.bill('2026-09-30', '20.00', true);
    const current = await w.bill('2026-10-31', '50.00', true);
    expect(await bills.compareBills(w.h, current)).toMatchObject({ priceEffect: '30.000000', consumptionEffect: '0.000000' });
  });

  it('the alert blames neither the tariff nor the consumption', async () => {
    const w = await world();
    await w.bill('2026-09-30', '20.00', false);
    const current = await w.bill('2026-10-31', '50.00', false);
    await bills.analyseBill(w.h, current);
    const alert = await prisma.discrepancy.findFirstOrThrow({ where: { householdId: w.h, billId: current } });
    expect(alert.type).toBe('AMOUNT_INCREASE');
    expect(alert.explanation).toContain('Sem decomposição');
    expect(alert.evidence).toMatchObject(NO_EFFECTS);
  });

  it('never compares or analyses another household’s bill', async () => {
    const mine = await world();
    const theirs = await world();
    await theirs.bill('2026-09-30', '20.00', false);
    const current = await theirs.bill('2026-10-31', '50.00', false);
    await expect(bills.compareBills(mine.h, current)).rejects.toBeInstanceOf(NotFoundException);
    await expect(bills.analyseBill(mine.h, current)).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.discrepancy.count({ where: { billId: current } })).toBe(0);
  });
});

describe('residual cases of the variance (#148)', () => {
  it('without lines, the physical variation is still shown and the totals are unchanged', async () => {
    const w = await world();
    await w.bill('2026-09-30', '20.00', false, { consumption: '100' });
    const current = await w.bill('2026-10-31', '50.00', false, { consumption: '150' });
    const variance = await bills.compareBills(w.h, current);
    expect(variance).toMatchObject({ ...NO_EFFECTS, totalDelta: '30.000000' });
    // Exact decimal text, never Number (ADR-0013): a float would hide differences below its precision.
    expect(variance.consumptionDelta).toBe('50.000000');
    expect(variance.consumptionDeltaPercent).toBe('50.00');
    expect(variance.narrative).toContain('Sem decomposição');
  });

  it('a one-off charge (OTHER) is not blamed on the tariff', async () => {
    const w = await world();
    await w.bill('2026-09-30', '60.00', false, { consumption: '300', lines: [{ lineType: 'ENERGY', amount: '60.00' }] });
    const current = await w.bill('2026-10-31', '85.00', false, {
      consumption: '300',
      lines: [
        { lineType: 'ENERGY', amount: '60.00' },
        { lineType: 'OTHER', amount: '25.00' },
      ],
    });
    const variance = await bills.compareBills(w.h, current);
    expect(variance).toMatchObject({ priceEffect: '0.000000', consumptionEffect: '0.000000', unexplained: '25.000000' });
    expect(variance.narrative).not.toMatch(/tarifa mais/);
    await bills.analyseBill(w.h, current);
    const alert = await prisma.discrepancy.findFirstOrThrow({ where: { householdId: w.h, billId: current } });
    expect(alert.type).toBe('AMOUNT_INCREASE');
  });

  it('with lines but no meter readings, the alert does not blame the consumption', async () => {
    const w = await world();
    await w.bill('2026-09-30', '60.00', false, { consumption: null, lines: [{ lineType: 'ENERGY', amount: '60.00' }] });
    const current = await w.bill('2026-10-31', '85.00', false, { consumption: null, lines: [{ lineType: 'ENERGY', amount: '85.00' }] });
    const variance = await bills.compareBills(w.h, current);
    // Taxes are known (no tax lines: zero), but without readings nothing is attributed to consumption or price.
    expect(variance).toMatchObject({ consumptionEffect: null, priceEffect: null, unexplained: null, taxEffect: '0.000000' });
    expect(variance.narrative).toContain('não traz leituras de contador');
    await bills.analyseBill(w.h, current);
    const alert = await prisma.discrepancy.findFirstOrThrow({ where: { householdId: w.h, billId: current } });
    expect(alert.type).toBe('AMOUNT_INCREASE');
  });
});
