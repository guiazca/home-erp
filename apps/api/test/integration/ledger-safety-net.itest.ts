/**
 * Safety net of the ledger (QA-001 TST-002, TST-004, TST-005) against a real
 * PostgreSQL. Synthetic data only. Each block fails when its rule is broken:
 * mutations M01, M07, M08 and M09.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, transactions } = connect();
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const account = (
    await accounts.create(H.householdId, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '100',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  return { ...H, account };
}

/** Everything the ledger writes for a household. */
async function written(householdId: string) {
  return {
    transactions: await prisma.transaction.count({ where: { householdId } }),
    postings: await prisma.posting.count({ where: { transaction: { householdId } } }),
    audit: await prisma.auditEvent.count({ where: { householdId, entityType: 'Transaction' } }),
  };
}
const NOTHING = { transactions: 0, postings: 0, audit: 0 };

describe('double entry', () => {
  // One cent, and the smallest unit the column can hold.
  for (const off of ['10.01', '10.000001', '9.99']) {
    it(`refuses an imbalance (-10.00 against ${off}) and writes nothing`, async () => {
      const w = await world('NET-BALANCE');
      await expect(
        ledger.createTransaction({
          householdId: w.householdId,
          kind: 'EXPENSE',
          description: 'unbalanced',
          date: day('2026-03-10'),
          postings: [
            { accountId: w.account, amount: '-10.00', currency: 'EUR' },
            { categoryId: w.expenseCategoryId, amount: off, currency: 'EUR' },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(await written(w.householdId)).toEqual(NOTHING);
    });
  }
});

describe('household ownership at the single write path', () => {
  const post = (householdId: string, accountId: string, categoryId: string) =>
    ledger.createTransaction({
      householdId,
      kind: 'EXPENSE',
      description: 'foreign id',
      date: day('2026-03-10'),
      postings: [
        { accountId, amount: '-10.00', currency: 'EUR' },
        { categoryId, amount: '10.00', currency: 'EUR' },
      ],
    });

  it("refuses another household's account and writes nothing", async () => {
    const mine = await world('NET-OWN-A');
    const theirs = await world('NET-OWN-B');
    await expect(post(mine.householdId, theirs.account, mine.expenseCategoryId)).rejects.toBeInstanceOf(NotFoundException);
    expect(await written(mine.householdId)).toEqual(NOTHING);
    expect(await prisma.posting.count({ where: { accountId: theirs.account } })).toBe(0);
  });

  it("refuses another household's category and writes nothing", async () => {
    const mine = await world('NET-CAT-A');
    const theirs = await world('NET-CAT-B');
    await expect(post(mine.householdId, mine.account, theirs.expenseCategoryId)).rejects.toBeInstanceOf(NotFoundException);
    expect(await written(mine.householdId)).toEqual(NOTHING);
    expect(await prisma.posting.count({ where: { categoryId: theirs.expenseCategoryId } })).toBe(0);
  });
});

describe('the balance report', () => {
  it('does not count a cancelled movement', async () => {
    const w = await world('NET-REPORT');
    const spend = (amount: string) =>
      transactions.createExpense(w.householdId, {
        accountId: w.account,
        categoryId: w.expenseCategoryId,
        amount,
        currency: 'EUR',
        date: day('2026-03-10'),
        description: `spend ${amount}`,
      });
    await spend('5.00');
    const cancelled = await spend('30.00');
    await transactions.cancel(w.householdId, cancelled.id, 'test cancellation');

    const report = await reports.balances(w.householdId, day('2026-03-15'), { role: 'OWNER', personId: null });
    // Oracle: 100 opening minus the 5 that stands.
    // The balance field of the account itself, not a substring anywhere in the report.
    expect(report.accounts.filter((a) => a.accountId === w.account)).toEqual([
      expect.objectContaining({ balance: '95.000000', currency: 'EUR' }),
    ]);
    expect(JSON.stringify(report)).not.toContain('65.000000');
  });
});
