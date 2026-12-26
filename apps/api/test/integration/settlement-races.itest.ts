/**
 * Validate and write in the same transaction (R2.2, ADR-0027): each operation
 * raced against what invalidates it, several rounds, with the invariant read by
 * an independent query. Real PostgreSQL, synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf, refusalText } from './refusal-text';
import { connect, makeHousehold, fixedAmount, unbalancedMovements } from './helpers';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { BillAdjustmentsService } from '../../src/modules/finance/contracts/bill-adjustments.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions, refunds } = connect();
const audit = new ContractAuditService(prisma);
const adjustments = new BillAdjustmentsService(prisma);
const contracts = new ContractsService(prisma);
const ROUNDS = 8;

beforeAll(async () => {
  await prisma.$connect();
});
// Whatever the race, the books close: every movement to zero in each currency.
afterEach(async () => {
  expect(await unbalancedMovements(prisma)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A bill of 50 paid by a debit of 50, 20 of which came back by a linked refund. */
async function returned(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const billId = newId();
  await prisma.bill.create({
    data: {
      id: billId,
      householdId: h,
      providerId,
      periodStart: day('2026-10-01'),
      periodEnd: day('2026-10-31'),
      issueDate: day('2026-11-01'),
      dueDate: day('2026-11-10'),
      totalAmount: '50.00',
      currency: 'EUR',
    },
  });
  const debitId = (
    await transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount: '50.00',
      currency: 'EUR',
      date: day('2026-11-08'),
      description: 'Débito',
    })
  ).id;
  await audit.linkPayment(h, billId, debitId);
  const credit = (
    await transactions.createIncome(h, {
      accountId: bank,
      categoryId: H.incomeCategoryId,
      amount: '20.00',
      currency: 'EUR',
      date: day('2026-11-15'),
      description: 'Devolução',
    })
  ).id;
  const { linkIds } = await refunds.link(h, {
    creditTransactionId: credit,
    allocations: [{ expenseTransactionId: debitId, amount: '20.00' }],
  });
  return { h, billId, debitId, credit, linkId: linkIds[0]! };
}

type World = Awaited<ReturnType<typeof returned>>;

/** Read straight from the tables, not through the services under test. */
async function invariant(w: World) {
  const [returnedNow] = await prisma.$queryRaw<Array<{ amount: string }>>`
    SELECT COALESCE(SUM(r.amount), 0)::text AS amount
    FROM finance.transaction_refund_links r
    JOIN finance.transactions c ON c.id = r."creditTransactionId"
    JOIN finance.bill_payments p ON p."transactionId" = r."expenseTransactionId" AND p."billId" = ${w.billId}::uuid
    WHERE r."householdId" = ${w.h}::uuid AND r."unlinkedAt" IS NULL AND c.status <> 'CANCELLED'`;
  const [decided] = await prisma.$queryRaw<Array<{ amount: string }>>`
    SELECT COALESCE(SUM(amount), 0)::text AS amount FROM finance.bill_adjustments
    WHERE "householdId" = ${w.h}::uuid AND "billId" = ${w.billId}::uuid AND "revokedAt" IS NULL`;
  return { returned: fixedAmount(returnedNow!.amount, 2), decided: fixedAmount(decided!.amount, 2) };
}

describe('a decision about returned money against what removes that money (CON-001)', () => {
  for (const [label, undo] of [
    ['undoing the refund link', (w: World) => refunds.unlink(w.h, w.linkId, 'engano')],
    ['cancelling the money received', (w: World) => transactions.cancel(w.h, w.credit, 'engano')],
    ['unlinking the debit from the bill', (w: World) => audit.unlinkPayment(w.h, w.billId, w.debitId, 'engano')],
  ] as const) {
    it(`${label}: no decision stays active without its money`, async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const w = await returned('CON-001');
        const [decision, removal] = await Promise.allSettled([
          adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '20' }),
          undo(w),
        ]);
        expect(removal.status).toBe('fulfilled');
        // A recusa traz um messageCode (ADR-0036): o texto é o do catálogo, não o do erro.
        if (decision.status === 'rejected') expect(refusalText(decision.reason)).toMatch(/excede/);
        const { returned: back, decided } = await invariant(w);
        expect(back).toBe('0.00');
        expect(decided).toBe('0.00');
      }
    });
  }

  it('another household’s decisions are not touched', async () => {
    const a = await returned('CON-001-A');
    const b = await returned('CON-001-B');
    await adjustments.create(b.h, b.billId, { kind: 'REOPENED', amount: '20' });
    await refunds.unlink(a.h, a.linkId, 'engano');
    expect((await invariant(b)).decided).toBe('20.00');
  });
});

describe('concurrent partial updates of one contract (CON-006)', () => {
  async function contract(label: string) {
    const { householdId: h } = await makeHousehold(prisma, label);
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
    const { id } = await contracts.create(h, {
      providerId,
      name: 'Internet',
      currency: 'EUR',
      startDate: '2026-01-01',
      contractedAmount: '40.00',
    });
    return { h, id };
  }
  const stored = (id: string) => prisma.contract.findUniqueOrThrow({ where: { id } });

  it('a discount and a lower price in parallel never leave a discount above the price', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const c = await contract('CON-006-DISCOUNT');
      await Promise.allSettled([
        contracts.update(c.h, c.id, { discountAmount: '30.00' }),
        contracts.update(c.h, c.id, { contractedAmount: '20.00' }),
      ]);
      const row = await stored(c.id);
      if (row.discountAmount !== null) expect(row.discountAmount.lessThanOrEqualTo(row.contractedAmount!)).toBe(true);
    }
  });

  it('a start and an end in parallel never leave the end before the start', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const c = await contract('CON-006-DATES');
      await Promise.allSettled([
        contracts.update(c.h, c.id, { endDate: '2026-03-01' }),
        contracts.update(c.h, c.id, { startDate: '2026-06-01' }),
      ]);
      const row = await stored(c.id);
      if (row.endDate !== null) expect(row.endDate >= row.startDate).toBe(true);
    }
  });

  it('another household cannot update the contract', async () => {
    const a = await contract('CON-006-A');
    const b = await contract('CON-006-B');
    await expect(await refusalOf(contracts.update(b.h, a.id, { discountAmount: '1.00' }))).toMatch(/não encontrado/);
    expect((await stored(a.id)).discountAmount).toBeNull();
  });
});
