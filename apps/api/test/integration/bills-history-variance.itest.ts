/**
 * Service bills: the history shows the newest bills (FIN-004), the variance
 * compares the same contract (DOM-007), and a retroactive price re-judges the
 * alerts it changes (DOM-015). Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { newId } from '../../src/shared/id';
import { formatIso } from '../../src/shared/dates';

const { prisma, accounts, transactions } = connect();
const bills = new BillsService(prisma);
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const shift = (base: Date, days: number) => new Date(base.getTime() + days * 86_400_000);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const contract = async (name: string, amount: string, startDate = day('2023-01-01')) => {
    const id = newId();
    await prisma.contract.create({ data: { id, householdId: h, providerId, name, contractedAmount: amount, currency: 'EUR', startDate } });
    await prisma.contractPriceVersion.create({
      data: {
        id: newId(),
        householdId: h,
        contractId: id,
        effectiveFrom: startDate,
        priceType: 'FIXED',
        contractedAmount: amount,
        toleranceAmount: '0',
      },
    });
    return id;
  };
  const bill = async (periodEnd: Date, total: string, contractId?: string) => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: h,
        providerId,
        contractId,
        periodStart: shift(periodEnd, -29),
        periodEnd,
        issueDate: periodEnd,
        dueDate: periodEnd,
        totalAmount: total,
        currency: 'EUR',
      },
    });
    return id;
  };
  const debit = async (date: Date, amount: string) => {
    const bank = (
      await accounts.create(h, {
        name: `Banco ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '1000',
        openingBalanceDate: day('2023-01-01'),
      })
    ).id;
    return (
      await transactions.createExpense(h, {
        accountId: bank,
        categoryId: H.expenseCategoryId,
        amount,
        currency: 'EUR',
        date,
        description: 'Débito',
      })
    ).id;
  };
  return { h, providerId, contract, bill, debit };
}

describe('bill history (FIN-004)', () => {
  it('returns the 36 newest bills, oldest first, so the 37th is shown', async () => {
    const w = await world('FIN-004');
    const ids: string[] = [];
    for (let m = 0; m < 37; m++)
      ids.push(await w.bill(day(`${2023 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-28`), '10.00'));
    const history = await bills.history(w.h, w.providerId);
    expect(history).toHaveLength(36);
    expect(history.at(-1)!.id).toBe(ids[36]);
    expect(history[0]!.id).toBe(ids[1]);
    const ends = history.map((b) => b.periodEnd);
    expect(ends).toEqual([...ends].sort());
  });

  it('never shows another household’s bills', async () => {
    const a = await world('FIN-004-A');
    const b = await world('FIN-004-B');
    await a.bill(day('2026-10-31'), '10.00');
    expect(await bills.history(b.h, a.providerId)).toEqual([]);
  });
});

describe('variance against the previous bill (DOM-007)', () => {
  it('compares a bill with the previous bill of the same contract', async () => {
    const w = await world('DOM-007');
    const internet = await w.contract('Internet', '40.00');
    const mobile = await w.contract('Móvel', '10.00');
    const first = await w.bill(day('2026-08-31'), '40.00', internet);
    await w.bill(day('2026-09-30'), '10.00', mobile);
    const current = await w.bill(day('2026-10-31'), '40.00', internet);
    const variance = await bills.compareBills(w.h, current);
    expect((variance.previous as { id: string }).id).toBe(first);
    expect(variance.totalDelta).toBe('0.000000');
  });

  it('a bill without a contract is compared with bills without a contract', async () => {
    const w = await world('DOM-007-NONE');
    const internet = await w.contract('Internet', '40.00');
    const first = await w.bill(day('2026-08-31'), '40.00');
    await w.bill(day('2026-09-30'), '10.00', internet);
    const current = await w.bill(day('2026-10-31'), '40.00');
    expect(((await bills.compareBills(w.h, current)).previous as { id: string }).id).toBe(first);
  });
});

describe('retroactive price and open alerts (DOM-015)', () => {
  const openFor = (h: string, billId: string) =>
    prisma.reviewItem.count({ where: { householdId: h, kind: 'DISCREPANCY', subjectId: billId, status: 'OPEN' } });

  it('closes the alerts the new price no longer supports, also for periods older than a year', async () => {
    const w = await world('DOM-015');
    const today = day(formatIso(new Date()));
    const contractId = await w.contract('Fibra', '40.00', shift(today, -900));
    const recent = await w.bill(shift(today, -60), '45.00', contractId);
    const old = await w.bill(shift(today, -500), '45.00', contractId);
    await audit.auditBill(w.h, recent, true);
    await audit.auditBill(w.h, old, true);
    expect([await openFor(w.h, recent), await openFor(w.h, old)]).toEqual([1, 1]);

    await contracts.update(w.h, contractId, {
      contractedAmount: '45.00',
      priceEffectiveFrom: formatIso(shift(today, -600)),
      confirmPastPrice: true,
    });

    expect([await openFor(w.h, recent), await openFor(w.h, old)]).toEqual([0, 0]);
  });

  it('also re-judges an alert on a debit without a bill', async () => {
    const w = await world('DOM-015-DEBIT');
    const today = day(formatIso(new Date()));
    const contractId = await w.contract('Fibra', '40.00', shift(today, -900));
    const debit = await w.debit(shift(today, -30), '45.00');
    await audit.auditDebit(w.h, contractId, debit, true);
    expect(await openFor(w.h, debit)).toBe(1);
    await contracts.update(w.h, contractId, {
      contractedAmount: '45.00',
      priceEffectiveFrom: formatIso(shift(today, -600)),
      confirmPastPrice: true,
    });
    expect(await openFor(w.h, debit)).toBe(0);
  });

  it('one bill that fails neither fails the saved price nor stops the others, and repeating the change retries it', async () => {
    const w = await world('DOM-015-FAIL');
    const today = day(formatIso(new Date()));
    const contractId = await w.contract('Fibra', '40.00', shift(today, -900));
    const ids: string[] = [];
    for (const ago of [500, 300, 60]) ids.push(await w.bill(shift(today, -ago), '45.00', contractId));
    for (const id of ids) await audit.auditBill(w.h, id, true);
    const debit = await w.debit(shift(today, -30), '45.00');
    await audit.auditDebit(w.h, contractId, debit, true);
    const open = () => Promise.all([...ids, debit].map((id) => openFor(w.h, id)));
    const versions = () => prisma.contractPriceVersion.count({ where: { householdId: w.h, contractId } });
    const change = { contractedAmount: '45.00', priceEffectiveFrom: formatIso(shift(today, -600)), confirmPastPrice: true };

    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const service = new ContractsService(prisma);
    const inner = (service as unknown as { audit: ContractAuditService }).audit;
    const real = inner.auditBill.bind(inner);
    const forced = vi
      .spyOn(inner, 'auditBill')
      .mockImplementation((h, billId, record) =>
        billId === ids[1] ? Promise.reject(Object.assign(new Error('Fornecedor 45.00'), { code: 'P2028' })) : real(h, billId, record),
      );
    try {
      await expect(service.update(w.h, contractId, change)).resolves.toBeUndefined();
      expect(await open()).toEqual([0, 1, 0, 0]);
      expect(await versions()).toBe(2);
      expect(logged.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual([
        { msg: 'contract_reaudit_failed', contractId, billId: ids[1], error: 'Error', code: 'P2028' },
      ]);

      forced.mockRestore();
      await service.update(w.h, contractId, change);
      expect(await open()).toEqual([0, 0, 0, 0]);
      expect(await versions()).toBe(2);
    } finally {
      logged.mockRestore();
    }
  });

  it('another household’s alerts are never touched', async () => {
    const a = await world('DOM-015-A');
    const b = await world('DOM-015-B');
    const today = day(formatIso(new Date()));
    const contractA = await a.contract('Fibra', '40.00', shift(today, -900));
    const contractB = await b.contract('Fibra', '40.00', shift(today, -900));
    const billB = await b.bill(shift(today, -60), '45.00', contractB);
    await audit.auditBill(b.h, billB, true);
    await contracts.update(a.h, contractA, {
      contractedAmount: '45.00',
      priceEffectiveFrom: formatIso(shift(today, -600)),
      confirmPastPrice: true,
    });
    expect(await openFor(b.h, billB)).toBe(1);
  });

  it('a price from today leaves the past alerts as they were', async () => {
    const w = await world('DOM-015-TODAY');
    const today = day(formatIso(new Date()));
    const contractId = await w.contract('Fibra', '40.00', shift(today, -900));
    const recent = await w.bill(shift(today, -60), '45.00', contractId);
    await audit.auditBill(w.h, recent, true);
    await contracts.update(w.h, contractId, { contractedAmount: '45.00' });
    expect(await openFor(w.h, recent)).toBe(1);
  });
});
