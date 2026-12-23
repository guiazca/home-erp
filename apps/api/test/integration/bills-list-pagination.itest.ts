/**
 * DE-12 (issue #173): the bill list of a provider is paged by cursor, so every
 * bill is reachable, while the 36-bill window stays for comparison and the
 * chart (FIN-004). Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { newId } from '../../src/shared/id';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';

const { prisma, accounts, transactions, refunds } = connect();
const bills = new BillsService(prisma);
const audit = new ContractAuditService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const bill = async (periodEnd: string, total = '10.00', pid = providerId, household = h) => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: household,
        providerId: pid,
        periodStart: day(periodEnd),
        periodEnd: day(periodEnd),
        issueDate: day(periodEnd),
        dueDate: day(periodEnd),
        totalAmount: total,
        currency: 'EUR',
      },
    });
    return id;
  };
  return { h, providerId, bill, expenseCategoryId: H.expenseCategoryId, incomeCategoryId: H.incomeCategoryId };
}

/** Reads every page, following nextCursor until it ends. */
async function readAll(householdId: string, providerId: string, limit: number) {
  const seen: string[] = [];
  let cursor: string | null = null;
  let guard = 0;
  do {
    const page: { items: { id: string }[]; nextCursor: string | null } = await bills.historyPage(householdId, providerId, cursor, limit);
    seen.push(...page.items.map((b) => b.id));
    cursor = page.nextCursor;
    if (++guard > 1000) throw new Error('pagination does not end');
  } while (cursor);
  return seen;
}

describe('bill list by cursor (DE-12)', () => {
  it('reaches every bill beyond the 36-bill window, once each, newest first', async () => {
    const w = await world('DE12-ALL');
    const created: { id: string; periodEnd: string }[] = [];
    // 75 bills across six years. Three share a period end, so the id decides their order.
    for (let m = 0; m < 72; m++) {
      const y = 2021 + Math.floor(m / 12);
      const mm = String((m % 12) + 1).padStart(2, '0');
      const periodEnd = `${y}-${mm}-28`;
      created.push({ id: await w.bill(periodEnd), periodEnd });
    }
    for (let i = 0; i < 3; i++) created.push({ id: await w.bill('2026-03-31'), periodEnd: '2026-03-31' });

    // Oracle: sorted here, independently of the code under test.
    const expected = [...created]
      .sort((a, b) => (a.periodEnd === b.periodEnd ? (a.id < b.id ? 1 : -1) : a.periodEnd < b.periodEnd ? 1 : -1))
      .map((b) => b.id);

    const seen = await readAll(w.h, w.providerId, 20);
    expect(seen).toHaveLength(75);
    expect(new Set(seen).size).toBe(75);
    expect(seen).toEqual(expected);
  });

  it('the oldest bill is reachable, which the 36-bill window alone never showed', async () => {
    const w = await world('DE12-OLDEST');
    const oldest = await w.bill('2019-01-31');
    for (let m = 0; m < 40; m++) await w.bill(`2025-${String((m % 12) + 1).padStart(2, '0')}-28`);
    const seen = await readAll(w.h, w.providerId, 10);
    expect(seen).toHaveLength(41);
    expect(seen.at(-1)).toBe(oldest);
  });

  it('a page ends with a nextCursor only while there are more bills', async () => {
    const w = await world('DE12-END');
    for (let m = 0; m < 3; m++) await w.bill(`2026-0${m + 1}-28`);
    const first = await bills.historyPage(w.h, w.providerId, null, 2);
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await bills.historyPage(w.h, w.providerId, first.nextCursor, 2);
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('an unknown cursor gives an empty page and reveals nothing', async () => {
    const w = await world('DE12-UNKNOWN');
    await w.bill('2026-01-28');
    const page = await bills.historyPage(w.h, w.providerId, newId(), 10);
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it('another household’s bill as cursor gives an empty page, never its position', async () => {
    const a = await world('DE12-CUR-A');
    const b = await world('DE12-CUR-B');
    await a.bill('2026-01-28');
    const foreign = await b.bill('2026-02-28');
    await b.bill('2026-03-28');
    const page = await bills.historyPage(a.h, a.providerId, foreign, 10);
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it('a cursor of the same household but another provider gives an empty page', async () => {
    const w = await world('DE12-CUR-PROVIDER');
    const other = newId();
    await prisma.provider.create({ data: { id: other, householdId: w.h, name: 'Outro fornecedor' } });
    await w.bill('2026-01-28');
    const otherBill = await w.bill('2026-02-28', '10.00', other);
    const page = await bills.historyPage(w.h, w.providerId, otherBill, 10);
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it('never lists another household’s bills', async () => {
    const a = await world('DE12-ISO-A');
    const b = await world('DE12-ISO-B');
    await a.bill('2026-10-31');
    const page = await bills.historyPage(b.h, a.providerId, null, 10);
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it('the list rows carry the same values as the comparison window, settlement included', async () => {
    const w = await world('DE12-SAME');
    const ids: string[] = [];
    for (let m = 0; m < 5; m++) ids.push(await w.bill(`2026-0${m + 1}-28`, `${10 + m}.50`));
    // Decisions on two bills, so the settlement fields are not all zero.
    const [, reopenedBill, , reducedBill] = ids;
    await prisma.billAdjustment.create({
      data: { id: newId(), householdId: w.h, billId: reopenedBill!, kind: 'REOPENED', amount: '5.00' },
    });
    await prisma.billAdjustment.create({
      data: { id: newId(), householdId: w.h, billId: reducedBill!, kind: 'REDUCTION', amount: '2.00' },
    });
    const window = await bills.history(w.h, w.providerId);
    const page = await bills.historyPage(w.h, w.providerId, null, 50);
    // Guard: the fixture really has settlement state, so the comparison below is not vacuous.
    expect(page.items.some((b) => b.hasSettlement)).toBe(true);
    const row = (b: (typeof page.items)[number]) => [b.id, b.totalAmount, b.pendingSettlement, b.hasSettlement];
    expect(page.items.map(row)).toEqual([...window].reverse().map(row));
    expect(page.items).toEqual([...window].reverse());
  });

  it('a bill whose returned money is not explained yet shows it as pending, in the list as in the window', async () => {
    const w = await world('DE12-PENDING');
    const billId = await w.bill('2026-04-28', '49.90');
    const bank = (await accounts.create(w.h, { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
    // The bill is paid by a debit of 49.90; 10.00 of it comes back and nobody has decided about it (C7-C).
    const debit = (
      await transactions.createExpense(w.h, {
        accountId: bank,
        categoryId: w.expenseCategoryId,
        amount: '49.90',
        currency: 'EUR',
        date: new Date('2026-04-29T00:00:00.000Z'),
        description: 'Pagamento fictício',
      })
    ).id;
    await audit.linkPayment(w.h, billId, debit);
    const credit = (
      await transactions.createIncome(w.h, {
        accountId: bank,
        categoryId: w.incomeCategoryId,
        amount: '10.00',
        currency: 'EUR',
        date: new Date('2026-05-02T00:00:00.000Z'),
        description: 'Devolução fictícia',
      })
    ).id;
    await refunds.link(w.h, { creditTransactionId: credit, allocations: [{ expenseTransactionId: debit, amount: '10.00' }] });

    const row = (await bills.historyPage(w.h, w.providerId, null, 10)).items.find((b) => b.id === billId)!;
    expect([row.pendingSettlement, row.hasSettlement]).toEqual(['10.000000', true]);
    const windowRow = (await bills.history(w.h, w.providerId)).find((b) => b.id === billId)!;
    expect([windowRow.pendingSettlement, windowRow.hasSettlement]).toEqual(['10.000000', true]);
  });

  it('the comparison window keeps 36 bills, with their values, when there are more', async () => {
    const w = await world('DE12-WINDOW');
    for (let m = 0; m < 50; m++) await w.bill(`${2022 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-28`, '10.00');
    expect(await bills.history(w.h, w.providerId)).toHaveLength(36);
    expect(await readAll(w.h, w.providerId, 50)).toHaveLength(50);
  });
});
