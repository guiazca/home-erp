/** Contract audit sweep in batches, against real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TODAY = day('2026-11-26');

/**
 * A household with one contract (39.90) and `count` bills billed at 49.90, so
 * every bill diverges and each one raises exactly one alert. `periodEnd` decides
 * the order the sweep reads them in; bills sharing a date are ties.
 */
async function household(label: string, periodEnds: string[]) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: 'Telecom Ficticia', serviceType: 'telecom' });
  const contract = await contracts.create(H.householdId, {
    providerId: provider.id,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
  });
  const billIds = periodEnds.map(() => newId());
  await prisma.bill.createMany({
    data: periodEnds.map((periodEnd, i) => ({
      id: billIds[i]!,
      householdId: H.householdId,
      providerId: provider.id,
      contractId: contract.id,
      periodStart: day(periodEnd.slice(0, 8) + '01'),
      periodEnd: day(periodEnd),
      issueDate: day(periodEnd),
      dueDate: day('2026-11-05'),
      totalAmount: '49.90',
      currency: 'EUR',
    })),
  });
  return { ...H, billIds };
}

/** Every bill of a household shaped as an alert count, so a missed or doubled bill shows up. */
async function alertsByBill(householdId: string) {
  const rows = await prisma.discrepancy.groupBy({ by: ['billId'], where: { householdId, billId: { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.billId!, r._count._all]));
}

describe('sweep processes every bill, not a fixed prefix', () => {
  it('(a) 520 bills beyond one batch are all audited and each raises its alert', async () => {
    const dates = Array.from({ length: 520 }, (_, i) => `2026-${String((i % 10) + 1).padStart(2, '0')}-28`);
    const H = await household('SWP-ALL', dates);

    const result = await audit.sweep(H.householdId, TODAY);

    expect(result).toEqual({ audited: 520, created: 520 });
    const perBill = await alertsByBill(H.householdId);
    expect(perBill.size).toBe(520);
    expect(H.billIds.every((id) => perBill.get(id) === 1)).toBe(true);
    // 520 bills take ~5 s alone and exceed the 30 s default under full-suite load: give them room.
  }, 60_000);

  it('(d) ties on periodEnd across batch boundaries: no skip, no duplicate', async () => {
    // Seven bills, three distinct dates, batches of two: every batch cuts through a tie.
    const dates = ['2026-10-31', '2026-10-31', '2026-10-31', '2026-09-30', '2026-09-30', '2026-09-30', '2026-09-30'];
    const H = await household('SWP-TIES', dates);

    const result = await audit.sweep(H.householdId, TODAY, 2);

    expect(result).toEqual({ audited: 7, created: 7 });
    const perBill = await alertsByBill(H.householdId);
    expect([...perBill.keys()].sort()).toEqual([...H.billIds].sort());
    expect([...perBill.values()].every((n) => n === 1)).toBe(true);
  });
});

describe('sweep is idempotent', () => {
  it('(b) running it twice over 520 bills changes neither the alerts nor the bills', async () => {
    const dates = Array.from({ length: 520 }, (_, i) => `2026-${String((i % 10) + 1).padStart(2, '0')}-28`);
    const H = await household('SWP-IDEM', dates);
    const billsBefore = await prisma.bill.findMany({ where: { householdId: H.householdId }, orderBy: { id: 'asc' } });

    await audit.sweep(H.householdId, TODAY);
    const alertsAfterFirst = await prisma.discrepancy.findMany({
      where: { householdId: H.householdId },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const second = await audit.sweep(H.householdId, TODAY);

    expect(second).toEqual({ audited: 520, created: 0 });
    expect(
      await prisma.discrepancy.findMany({ where: { householdId: H.householdId }, select: { id: true }, orderBy: { id: 'asc' } }),
    ).toEqual(alertsAfterFirst);
    expect(await prisma.reviewItem.count({ where: { householdId: H.householdId } })).toBe(520);
    expect(await prisma.bill.findMany({ where: { householdId: H.householdId }, orderBy: { id: 'asc' } })).toEqual(billsBefore);
    // Two sweeps over 520 bills take ~8 s alone; under full-suite load they passed 30 s and failed.
  }, 60_000);

  it('(e) an alert the user resolved between two sweeps stays closed', async () => {
    const H = await household('SWP-USER', ['2026-10-31']);
    await audit.sweep(H.householdId, TODAY);
    await prisma.reviewItem.updateMany({
      where: { householdId: H.householdId },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolution: 'Resolvido pelo utilizador.' },
    });

    expect(await audit.sweep(H.householdId, TODAY)).toEqual({ audited: 1, created: 0 });
    expect(await prisma.discrepancy.count({ where: { householdId: H.householdId } })).toBe(1);
    expect(
      await prisma.reviewItem.findFirst({ where: { householdId: H.householdId }, select: { status: true, resolution: true } }),
    ).toEqual({
      status: 'RESOLVED',
      resolution: 'Resolvido pelo utilizador.',
    });
  });
});

describe('sweep stays inside its household', () => {
  it('(c) bills of another household are never audited nor changed', async () => {
    const mine = await household('SWP-ISO-A', ['2026-10-31', '2026-10-31', '2026-09-30']);
    const other = await household('SWP-ISO-B', ['2026-10-31', '2026-08-31', '2026-07-31', '2026-10-31']);
    const otherBefore = await prisma.bill.findMany({ where: { householdId: other.householdId }, orderBy: { id: 'asc' } });
    const spy = vi.spyOn(audit, 'auditBill');

    try {
      expect(await audit.sweep(mine.householdId, TODAY, 2)).toEqual({ audited: 3, created: 3 });
      // A sweep that timed out in an earlier test keeps running in the background and may still call the
      // spy for its own household. Only this household's calls are judged here, and none may name the other.
      const mineCalls = spy.mock.calls.filter((c) => c[0] === mine.householdId);
      expect(mineCalls.map((c) => c[1]).sort()).toEqual([...mine.billIds].sort());
      expect(spy.mock.calls.filter((c) => c[0] === other.householdId)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.discrepancy.count({ where: { householdId: other.householdId } })).toBe(0);
    expect(await prisma.bill.findMany({ where: { householdId: other.householdId }, orderBy: { id: 'asc' } })).toEqual(otherBefore);

    // The other household is still fully processable afterwards.
    expect(await audit.sweep(other.householdId, TODAY, 2)).toEqual({ audited: 4, created: 4 });
  });
});
