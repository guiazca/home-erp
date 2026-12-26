/**
 * State read before a row lock is read again after it (financial audit, FIN-017), against a real
 * PostgreSQL. Each case holds the lock in a second transaction, changes the movement, and only then
 * lets the operation under test go on. Synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { connect, makeHousehold, unbalancedMovements } from './helpers';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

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

const bankAccount = async (householdId: string) =>
  (await accounts.create(householdId, { name: `Banco ${newId().slice(-6)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;

type Household = Awaited<ReturnType<typeof makeHousehold>>;
const movement = async (kind: 'createExpense' | 'createIncome', H: Household, accountId: string) =>
  (
    await transactions[kind](H.householdId, {
      accountId,
      categoryId: kind === 'createExpense' ? H.expenseCategoryId : H.incomeCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'Movimento sintetico',
    })
  ).id;

/** Runs `operation` while another transaction holds the row and changes it before committing. */
async function whileLocked<T>(id: string, change: (tx: Prisma.TransactionClient) => Promise<unknown>, operation: () => Promise<T>) {
  let outcome: Promise<PromiseSettledResult<T>[]> | undefined;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid FOR UPDATE`;
    await change(tx);
    outcome = Promise.allSettled([operation()]);
    // Long enough for the operation to read the old row and queue behind the lock.
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  return (await outcome!)[0]!;
}

describe('recategorising a movement that is cancelled meanwhile', () => {
  it('is refused and leaves the category of the cancelled movement alone', async () => {
    const H = await makeHousehold(prisma, 'LOCK-CAT');
    const id = await movement('createExpense', H, await bankAccount(H.householdId));
    const categoryId = newId();
    await prisma.category.create({ data: { id: categoryId, householdId: H.householdId, name: 'Outra', type: 'EXPENSE' } });

    const result = await whileLocked(
      id,
      (tx) => tx.transaction.update({ where: { id }, data: { status: 'CANCELLED' } }),
      () => transactions.recategorize(H.householdId, id, categoryId),
    );

    expect(result).toMatchObject({ status: 'rejected', reason: expect.any(BadRequestException) });
    expect(await prisma.posting.count({ where: { transactionId: id, categoryId } })).toBe(0);
    expect(await prisma.transactionRevision.count({ where: { transactionId: id } })).toBe(0);
  });
});

describe('pairing a movement that changes meanwhile', () => {
  it('writes the revision of the movement as it is after the lock', async () => {
    const H = await makeHousehold(prisma, 'LOCK-PAIR');
    const debit = await movement('createExpense', H, await bankAccount(H.householdId));
    const credit = await movement('createIncome', H, await bankAccount(H.householdId));

    const result = await whileLocked(
      debit,
      (tx) => tx.transaction.update({ where: { id: debit }, data: { notes: 'escrito entretanto' } }),
      () => pairing.pair(H.householdId, debit, credit),
    );

    expect(result.status).toBe('fulfilled');
    const revision = await prisma.transactionRevision.findFirstOrThrow({ where: { transactionId: debit } });
    expect(revision.previousState).toMatchObject({ notes: 'escrito entretanto' });
  });
});
