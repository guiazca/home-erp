/** Regressions from the functional audit of 26/11: recurring charges. Synthetic data only. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { ChargeTopUp } from '../../src/modules/finance/recurring/charge-top-up';
import { MaintenanceService } from '../../src/platform/maintenance/maintenance.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const recurring = new RecurringService(prisma);
// Without MAINTENANCE_FILE: no restore is ever on.
const topUp = new ChargeTopUp(prisma, recurring, new MaintenanceService(undefined));
const calendar = new CalendarService(prisma);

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
const iso = (d: Date) => d.toISOString().slice(0, 10);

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
  const rule = await recurring.create(h, {
    name: 'Renda',
    accountId: bank,
    categoryId: H.expenseCategoryId,
    expectedAmount: '800',
    currency: 'EUR',
    frequency: 'MONTHLY',
    dayOfMonth: 5,
    startDate: day('2026-01-01'),
  });
  const charges = () => prisma.expectedCharge.findMany({ where: { ruleId: rule.id }, orderBy: { dueDate: 'asc' } });
  const spend = (amount = '800') =>
    transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-26'),
      description: 'Pagamento',
    });
  const alerts = () => prisma.reviewItem.findMany({ where: { householdId: h }, select: { kind: true, status: true } });
  return { ...H, h, rule, charges, spend, alerts };
}

describe('recurring charges', () => {
  it('the window of future charges is topped up: a rule never runs out', async () => {
    const w = await world('REC-TOPUP');
    const first = await w.charges();
    expect(first).toHaveLength(6);
    // Months later, most of them are in the past.
    await prisma.expectedCharge.deleteMany({ where: { id: { in: first.slice(1).map((c) => c.id) } } });
    await Promise.all([topUp.run(), topUp.run()]);
    const after = await w.charges();
    expect(after.map((c) => iso(c.dueDate))).toEqual(first.map((c) => iso(c.dueDate)));
  });

  it('cancelling the payment expects the charge again and drops what was said about its amount', async () => {
    const w = await world('REC-CANCEL');
    const charge = (await w.charges())[0]!;
    const paid = await w.spend('950');
    await recurring.matchCharge(w.h, charge.id, paid.id);
    expect(await w.alerts()).toEqual([{ kind: 'DISCREPANCY', status: 'OPEN' }]);
    await transactions.cancel(w.h, paid.id, 'duplicado');
    expect((await w.charges())[0]!.status).toBe('EXPECTED');
    expect(await w.alerts()).toEqual([{ kind: 'DISCREPANCY', status: 'RESOLVED' }]);
    const again = await w.spend();
    await expect(recurring.matchCharge(w.h, charge.id, again.id)).resolves.toMatchObject({ matched: true });
  });

  it('paying a charge reported as missing closes that alert', async () => {
    const w = await world('REC-LATE');
    const charge = (await w.charges())[0]!;
    await recurring.detectMissingCharges(w.h, new Date(charge.dueDate.getTime() + 30 * 86_400_000));
    const open = async () => (await w.alerts()).filter((a) => a.status === 'OPEN' && a.kind === 'MISSING_CHARGE').length;
    expect(await open()).toBeGreaterThan(0);
    const before = await open();
    await recurring.matchCharge(w.h, charge.id, (await w.spend()).id);
    expect(await open()).toBe(before - 1);
  });

  // "Today" is pinned because it decides which charge comes first: after the move to day 25,
  // a current-month charge can be due before the settled one. These are the edges of
  // that window (days 6 to 25).
  it.each(['2026-12-05', '2026-12-06', '2026-12-25', '2026-12-26'])(
    'changing the day does not create a second charge for a period already settled (today %s)',
    async (today) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${today}T12:00:00.000Z`));
      const w = await world('REC-DAY');
      const charge = (await w.charges())[0]!;
      await recurring.matchCharge(w.h, charge.id, (await w.spend()).id);
      await recurring.update(w.h, w.rule.id, { dayOfMonth: 25 });
      const after = await w.charges();
      const months = after.map((c) => iso(c.dueDate).slice(0, 7));
      expect(new Set(months).size).toBe(months.length);
      expect(after.find((c) => c.id === charge.id)?.status).toBe('MATCHED');
    },
  );

  it('a bill of zero asks for nothing and is never overdue', async () => {
    const w = await world('REC-ZERO');
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: w.h, name: 'Fornecedor' } });
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: w.h,
        providerId,
        periodStart: day('2026-09-01'),
        periodEnd: day('2026-09-30'),
        issueDate: day('2026-10-01'),
        dueDate: day('2026-10-10'),
        totalAmount: '0',
        currency: 'EUR',
      },
    });
    const events = (
      await calendar.events(w.h, { from: day('2026-10-01'), to: day('2026-10-31') }, day('2026-11-26'), { role: 'OWNER', personId: null })
    ).events;
    expect(events.find((e) => e.id === `bill:${id}`)).toMatchObject({ status: 'PAID', outstanding: '0.000000' });
  });
});
