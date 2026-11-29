/**
 * IMP-020: transfer pairing analyses only the most recent movements, and the
 * response must say so when something was left out. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ExchangeRatesService } from '../../src/exchange-rates/exchange-rates.service';
import { TransferPairingService } from '../../src/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const window = [day('2026-10-01'), day('2026-10-31')] as const;

/** A household holding `count` one-euro expenses, inserted in bulk. */
async function householdWithExpenses(count: number) {
  const H = await makeHousehold(prisma, 'PAIR-LIMIT');
  const accountId = (
    await accounts.create(H.householdId, { name: `Bank ${newId().slice(-6)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalanceDate: day('2026-01-01') })
  ).id;
  const ids = Array.from({ length: count }, () => newId());
  await prisma.$transaction([
    prisma.transaction.createMany({
      data: ids.map((id) => ({ id, householdId: H.householdId, kind: 'EXPENSE' as const, description: 'Synthetic', date: day('2026-10-15') })),
    }),
    prisma.posting.createMany({
      data: ids.flatMap((transactionId) => [
        { id: newId(), transactionId, accountId, amount: '-1', currency: 'EUR' },
        { id: newId(), transactionId, categoryId: H.expenseCategoryId, amount: '1', currency: 'EUR' },
      ]),
    }),
  ]);
  return H.householdId;
}

describe('transfer candidates over the analysis limit', () => {
  it('does not report a cut when every movement of the period was analysed', async () => {
    const h = await householdWithExpenses(2000);
    expect(await pairing.candidates(h, ...window)).toMatchObject({ truncated: false, limit: 2000 });
  });

  it('says that older movements were left out, only for the household concerned', async () => {
    const over = await householdWithExpenses(2001);
    const small = await householdWithExpenses(1);
    expect(await pairing.candidates(over, ...window)).toMatchObject({ truncated: true, limit: 2000 });
    expect(await pairing.candidates(small, ...window)).toMatchObject({ truncated: false, limit: 2000 });
  });
});
