/**
 * FIN-005 (financial audit), ADR-0057: the database keeps the ledger balanced and keeps booked
 * lines as written, whatever the application does. Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions, ledger } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function movement(label: string) {
  const H = await makeHousehold(prisma, label);
  const account = await accounts.create(H.householdId, {
    name: 'Conta',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '0',
  });
  const expense = await transactions.createExpense(H.householdId, {
    accountId: account.id,
    categoryId: H.expenseCategoryId,
    amount: '10.00',
    currency: 'EUR',
    date: new Date('2026-12-01T00:00:00.000Z'),
    description: 'Compra',
  });
  const lines = await prisma.posting.findMany({ where: { transactionId: expense.id }, orderBy: { amount: 'asc' } });
  return { ...H, accountId: account.id, transactionId: expense.id, lines };
}

describe('the ledger in the database (ADR-0057)', () => {
  it('refuses a line that leaves its movement unbalanced', async () => {
    const M = await movement('LEDGER-ADD');

    await expect(
      prisma.posting.create({
        data: { id: newId(), transactionId: M.transactionId, accountId: M.accountId, amount: '1', currency: 'EUR' },
      }),
    ).rejects.toThrow(/does not balance/);
    await expect(prisma.posting.delete({ where: { id: M.lines[0]!.id } })).rejects.toThrow(/does not balance/);
    expect(await prisma.posting.count({ where: { transactionId: M.transactionId } })).toBe(2);
  });

  it('refuses another amount or account on a booked line, even one that keeps the sum', async () => {
    const M = await movement('LEDGER-EDIT');
    const rewrite = prisma.$transaction(
      M.lines.map((l) => prisma.posting.update({ where: { id: l.id }, data: { amount: l.amount.times(2) } })),
    );

    await expect(rewrite).rejects.toThrow(/is booked/);
    const account = M.lines.find((l) => l.accountId)!;
    const other = await accounts.create(M.householdId, {
      name: 'Outra',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '0',
    });
    await expect(prisma.posting.update({ where: { id: account.id }, data: { accountId: other.id } })).rejects.toThrow(/is booked/);
  });

  it('keeps the category and the memo changeable, and lets a whole movement be deleted', async () => {
    const M = await movement('LEDGER-ALLOWED');
    const categorised = M.lines.find((l) => l.categoryId)!;

    await expect(prisma.posting.update({ where: { id: categorised.id }, data: { memo: 'nota' } })).resolves.toBeDefined();
    await expect(prisma.transaction.delete({ where: { id: M.transactionId } })).resolves.toBeDefined();
  });

  it('refuses in the application what would only balance before being rounded to 6 decimals', async () => {
    const M = await movement('LEDGER-ROUNDING');
    const line = (amount: string) => ({ accountId: M.accountId, amount, currency: 'EUR' });

    await expect(
      ledger.createTransaction({
        householdId: M.householdId,
        kind: 'EXPENSE',
        description: 'x',
        date: new Date('2026-12-01T00:00:00.000Z'),
        postings: [line('-1'), line('0.0000005'), line('0.9999995')],
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'LEDGER_CURRENCY_NOT_BALANCED' } });
  });
});
