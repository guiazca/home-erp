/**
 * Calendar, budget and alerts agree on which expected charge a contract bill
 * stands for (QA-001 DOM-004; D10 for paused rules). Real PostgreSQL,
 * synthetic data only. "Today" is pinned.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold, fixedAmount } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const recurring = new RecurringService(prisma);
const calendar = new CalendarService(prisma);
const budgets = new BudgetsService(prisma);
const bills = new BillsService(prisma);
const audit = new ContractAuditService(prisma);
const contracts = new ContractsService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterEach(() => {
  vi.useRealTimers();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const setToday = (s: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${s}T12:00:00.000Z`));
};

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '5000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: 'ISP' } });
  const contractId = (
    await contracts.create(h, { providerId, name: 'Fibra', currency: 'EUR', startDate: '2025-01-01', contractedAmount: '100.00' })
  ).id;
  await budgets.setLimit(h, { month: day('2026-11-01'), categoryId: H.expenseCategoryId, currency: 'EUR', plannedAmount: '500.00' });

  const rule = async (name: string, dayOfMonth: number, amount: string | undefined = '100.00', startDate = '2026-11-01') =>
    (
      await recurring.create(h, {
        name,
        contractId,
        accountId: bank,
        categoryId: H.expenseCategoryId,
        expectedAmount: amount,
        currency: 'EUR',
        frequency: 'MONTHLY',
        dayOfMonth,
        startDate: day(startDate),
        toleranceDays: 0,
      })
    ).id;
  const bill = async (dueDate: string, totalAmount = '100.00') =>
    (
      await bills.create(h, {
        providerId,
        contractId,
        // Several bills of one period and amount on purpose.
        allowDuplicate: true,
        periodStart: day('2026-10-01'),
        periodEnd: day('2026-10-31'),
        issueDate: day('2026-11-01'),
        dueDate: day(dueDate),
        totalAmount,
        currency: 'EUR',
      })
    ).id;
  const pay = async (billId: string, amount: string) => {
    const t = await transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-02'),
      description: 'Débito direto',
    });
    await audit.linkPayment(h, billId, t.id);
    return t;
  };
  const line = async () => {
    const status = await budgets.status(h, day('2026-11-01'), { role: 'OWNER', personId: null });
    const l = status.byCurrency[0]!.lines[0]!;
    return {
      spent: fixedAmount(l.spent, 2),
      committed: fixedAmount(l.committed, 2),
      available: fixedAmount(l.availableAfterCommitted, 2),
    };
  };
  const events = async (from: string, to: string) =>
    (await calendar.events(h, { from: day(from), to: day(to) }, new Date(), { role: 'OWNER', personId: null })).events
      .filter((e) => e.source === 'RECURRING' || e.source === 'BILL')
      .map((e) => `${e.source} ${e.date} ${e.status}`);
  const openMissing = () => prisma.reviewItem.findMany({ where: { householdId: h, kind: 'MISSING_CHARGE', status: 'OPEN' } });
  const chargeOf = async (ruleId: string, date: string) =>
    prisma.expectedCharge.findFirstOrThrow({ where: { ruleId, dueDate: day(date) } });
  return { ...H, h, bank, contractId, rule, bill, pay, line, events, openMissing, chargeOf };
}

describe('DOM-004: a contract bill stands for its expected charge everywhere', () => {
  it('paid: nothing committed, no "did not arrive" alert, one paid event', async () => {
    setToday('2026-11-01');
    const w = await world('COH-PAID');
    await w.rule('Fibra', 5);
    const billId = await w.bill('2026-11-06');
    await w.pay(billId, '100.00');
    expect(await w.line()).toEqual({ spent: '100.00', committed: '0.00', available: '400.00' });
    expect(await w.events('2026-11-01', '2026-11-30')).toEqual(['BILL 2026-11-06 PAID']);
    setToday('2026-11-20');
    expect(await recurring.detectMissingCharges(w.h)).toBe(0);
    expect(await w.openMissing()).toEqual([]);
    expect(await w.line()).toEqual({ spent: '100.00', committed: '0.00', available: '400.00' });
  });

  it('unpaid or partly paid: what is committed is what the bill still asks for', async () => {
    setToday('2026-11-01');
    const w = await world('COH-OPEN');
    await w.rule('Fibra', 5);
    const billId = await w.bill('2026-11-06', '112.50');
    expect(await w.line()).toEqual({ spent: '0.00', committed: '112.50', available: '387.50' });
    await w.pay(billId, '40.00');
    expect(await w.line()).toEqual({ spent: '40.00', committed: '72.50', available: '387.50' });
    setToday('2026-11-20');
    expect(await recurring.detectMissingCharges(w.h)).toBe(0);
    // The same answer once overdue, before and after the checks.
    expect(await w.line()).toEqual({ spent: '40.00', committed: '72.50', available: '387.50' });
  });

  it('a variable charge takes the amount of the bill', async () => {
    setToday('2026-11-01');
    const w = await world('COH-VAR');
    await w.rule('Fibra', 5, undefined);
    await w.bill('2026-11-06', '61.30');
    expect((await w.line()).committed).toBe('61.30');
  });

  it('an alert already open is closed when the bill appears, once', async () => {
    setToday('2026-11-01');
    const w = await world('COH-LATE');
    const ruleId = await w.rule('Fibra', 5);
    setToday('2026-11-08');
    expect(await recurring.detectMissingCharges(w.h)).toBe(1);
    const billId = await w.bill('2026-11-09');
    // Reading does not depend on the checks having run.
    expect((await w.line()).committed).toBe('100.00');
    await w.pay(billId, '100.00');
    expect((await w.line()).committed).toBe('0.00');
    await Promise.all([recurring.detectMissingCharges(w.h), recurring.detectMissingCharges(w.h)]);
    await recurring.detectMissingCharges(w.h);
    expect(await w.openMissing()).toEqual([]);
    const alerts = await prisma.reviewItem.findMany({ where: { householdId: w.h, kind: 'MISSING_CHARGE' } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.resolution).toContain('fatura');
    expect((await w.chargeOf(ruleId, '2026-11-05')).status).toBe('EXPECTED');
  });

  it('one bill stands for one charge: the other rule of the contract stays expected', async () => {
    setToday('2026-11-01');
    const w = await world('COH-TWO');
    await w.rule('Serviço', 5, '100.00');
    await w.rule('Equipamento', 5, '15.00');
    await w.pay(await w.bill('2026-11-05'), '100.00');
    expect(await w.line()).toEqual({ spent: '100.00', committed: '15.00', available: '385.00' });
    setToday('2026-11-08');
    expect(await recurring.detectMissingCharges(w.h)).toBe(1);
    expect((await w.openMissing()).map((a) => a.title)).toEqual(['Equipamento não chegou']);
  });

  it('the choice does not depend on the window being looked at', async () => {
    setToday('2026-11-01');
    const w = await world('COH-WINDOW');
    await w.rule('Cedo', 18);
    await w.rule('Tarde', 22);
    await w.bill('2026-11-21');
    const month = await w.events('2026-11-01', '2026-11-30');
    expect(month).toEqual(['RECURRING 2026-11-18 FORECAST', 'BILL 2026-11-21 CONFIRMED']);
    // A window without the replaced charge or the bill.
    expect(await w.events('2026-11-17', '2026-11-19')).toEqual(['RECURRING 2026-11-18 FORECAST']);
    expect(await w.events('2026-11-22', '2026-11-23')).toEqual([]);
  });

  it('also when a chain of bills, each pushing the next, starts a year before the window', async () => {
    setToday('2026-01-01');
    const w = await world('COH-CHAIN');
    const id = await w.rule('Fibra', 15, '100.00', '2026-01-01');
    await prisma.recurringRule.update({ where: { id }, data: { toleranceDays: 60 } });
    // One bill too many in January, then one a month five days after the charge:
    // each finds its own month taken and stands for the next one.
    await w.bill('2026-01-15');
    for (let month = 1; month <= 12; month++) await w.bill(`2026-${String(month).padStart(2, '0')}-20`);
    const charges = async (from: string, to: string) => (await w.events(from, to)).filter((e) => e.startsWith('RECURRING 2027-01'));
    const wide = await charges('2026-01-01', '2027-01-31');
    expect(await charges('2027-01-01', '2027-01-31')).toEqual(wide);
    expect(wide).toEqual([]);
  });

  it('a bill too far from the charge, or a credit, stands for nothing', async () => {
    setToday('2026-11-01');
    const w = await world('COH-FAR');
    await w.rule('Fibra', 5);
    await w.bill('2026-11-18');
    await w.bill('2026-11-05', '-20.00');
    expect((await w.line()).committed).toBe('100.00');
    setToday('2026-11-08');
    expect(await recurring.detectMissingCharges(w.h)).toBe(1);
  });

  it('paid or discarded charges are never committed again by a bill', async () => {
    setToday('2026-11-01');
    const w = await world('COH-DECIDED');
    const a = await w.rule('A', 5);
    await recurring.dismissCharge(w.h, (await w.chargeOf(a, '2026-11-05')).id, 'não vem');
    await w.bill('2026-11-05');
    expect((await w.line()).committed).toBe('0.00');
  });
});

describe('D10: what a paused rule still owes stays in the budget', () => {
  it('commits the preserved charge, raises no alert while paused, and one after resuming', async () => {
    setToday('2026-11-01');
    const w = await world('COH-PAUSE');
    const ruleId = await w.rule('Fibra', 5);
    setToday('2026-11-12');
    await recurring.update(w.h, ruleId, { isActive: false });
    expect((await w.line()).committed).toBe('100.00');
    expect(await w.events('2026-11-01', '2026-12-31')).toEqual(['RECURRING 2026-11-05 OVERDUE']);
    expect(await recurring.detectMissingCharges(w.h)).toBe(0);
    await recurring.update(w.h, ruleId, { isActive: true });
    expect(await recurring.detectMissingCharges(w.h)).toBe(1);
  });
});

describe('isolation', () => {
  it('the bills and checks of a household change nothing in another', async () => {
    setToday('2026-11-01');
    const a = await world('COH-ISO-A');
    const b = await world('COH-ISO-B');
    await a.rule('Fibra', 5);
    await b.rule('Fibra', 5);
    await a.pay(await a.bill('2026-11-05'), '100.00');
    expect((await b.line()).committed).toBe('100.00');
    setToday('2026-11-08');
    await recurring.detectMissingCharges(a.h);
    expect(await b.openMissing()).toEqual([]);
    expect(await prisma.expectedCharge.count({ where: { rule: { householdId: b.h }, status: 'MISSING' } })).toBe(0);
  });
});
