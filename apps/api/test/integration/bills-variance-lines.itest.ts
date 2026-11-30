/**
 * A bill without lines is not decomposed: nothing is attributed to the tariff
 * (DOM-008, DE-13). Real PostgreSQL, synthetic data only.
 */
import { NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/bills/bills.service';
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
  const bill = async (periodEnd: string, total: string, withLines: boolean) => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id, householdId: h, providerId, periodStart: day(`${periodEnd.slice(0, 7)}-01`), periodEnd: day(periodEnd),
        issueDate: day(periodEnd), dueDate: day(periodEnd), totalAmount: total, currency: 'EUR', consumption: '100', consumptionUnit: 'kWh',
      },
    });
    if (withLines) {
      await prisma.billLine.create({ data: { id: newId(), billId: id, description: 'Energia', lineType: 'ENERGY', amount: total, currency: 'EUR' } });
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
