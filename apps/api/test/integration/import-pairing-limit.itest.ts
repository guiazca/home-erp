/**
 * IMP-020 and DE-12: transfer pairing analyses a chosen period in full, keeps
 * movements just outside it as context (so boundary pairs are counted, not
 * lost, and ambiguity is judged on the whole neighbourhood), and never proposes
 * pairs from an incomplete analysis. Synthetic data only.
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
const OCTOBER = [day('2026-10-01'), day('2026-10-31')] as const;
const SEPT_TO_OCT = [day('2026-09-01'), day('2026-10-31')] as const;

type Row = { accountId: string; amount: string; date: string };

/** A synthetic household with two bank accounts (EUR) and the usual categories. */
async function household() {
  const H = await makeHousehold(prisma, 'PAIR-LIMIT');
  const bank = async (name: string) =>
    (await accounts.create(H.householdId, { name: `${name} ${newId().slice(-6)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalanceDate: day('2026-01-01') })).id;
  return { ...H, a: await bank('A'), b: await bank('B') };
}

/** Inserts movements in bulk. A negative amount is an expense, a positive one an income. */
async function insert(H: { householdId: string; expenseCategoryId: string; incomeCategoryId: string }, rows: Row[]) {
  const ids = rows.map(() => newId());
  await prisma.$transaction([
    prisma.transaction.createMany({
      data: rows.map((r, i) => ({
        id: ids[i]!,
        householdId: H.householdId,
        kind: r.amount.startsWith('-') ? ('EXPENSE' as const) : ('INCOME' as const),
        description: 'Synthetic',
        date: day(r.date),
      })),
    }),
    prisma.posting.createMany({
      data: rows.flatMap((r, i) => [
        { id: newId(), transactionId: ids[i]!, accountId: r.accountId, amount: r.amount, currency: 'EUR' },
        {
          id: newId(),
          transactionId: ids[i]!,
          categoryId: r.amount.startsWith('-') ? H.expenseCategoryId : H.incomeCategoryId,
          amount: r.amount.startsWith('-') ? r.amount.slice(1) : `-${r.amount}`,
          currency: 'EUR',
        },
      ]),
    }),
  ]);
}

/** `count` one-euro expenses on `accountId`, all on `date`: they never pair. */
const bulkExpenses = (accountId: string, count: number, date: string): Row[] =>
  Array.from({ length: count }, () => ({ accountId, amount: '-1', date }));

describe('transfer candidates over the analysis limit', () => {
  it('does not report a cut when every movement of the period was analysed', async () => {
    const H = await household();
    await insert(H, bulkExpenses(H.a, 2000, '2026-10-15'));
    expect(await pairing.candidates(H.householdId, ...OCTOBER)).toMatchObject({ truncated: false, limit: 2000 });
  });

  it('says that movements of the period were left out, only for the household concerned', async () => {
    const over = await household();
    await insert(over, bulkExpenses(over.a, 2001, '2026-10-15'));
    const small = await household();
    await insert(small, bulkExpenses(small.a, 1, '2026-10-15'));
    expect(await pairing.candidates(over.householdId, ...OCTOBER)).toMatchObject({ truncated: true, limit: 2000, candidates: [] });
    expect(await pairing.candidates(small.householdId, ...OCTOBER)).toMatchObject({ truncated: false, limit: 2000 });
  });

  it('proposes no pair from an incomplete period, even one that was analysed', async () => {
    // RED before the fix: the pair sits on the newest days, so the old cut kept it and proposed it.
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-10-15'),
      { accountId: H.a, amount: '-50', date: '2026-10-20' },
      { accountId: H.b, amount: '50', date: '2026-10-20' },
    ]);
    expect(await pairing.candidates(H.householdId, ...OCTOBER)).toMatchObject({ truncated: true, candidates: [] });
  });

  it('analyses a full period even when the household has many movements outside it', async () => {
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-09-10'),
      { accountId: H.a, amount: '-50', date: '2026-10-20' },
      { accountId: H.b, amount: '50', date: '2026-10-20' },
    ]);
    const result = await pairing.candidates(H.householdId, ...OCTOBER);
    expect(result).toMatchObject({ truncated: false });
    expect(result.candidates).toHaveLength(1);
  });

  it('withholds pairs when the movements around the period edges exceed the limit', async () => {
    // RED before the fix: those neighbours are context the old code never read.
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-09-29'),
      { accountId: H.a, amount: '-50', date: '2026-10-10' },
      { accountId: H.b, amount: '50', date: '2026-10-10' },
    ]);
    expect(await pairing.candidates(H.householdId, ...OCTOBER)).toMatchObject({ truncated: true, candidates: [] });
  });
});

describe('transfer candidates at the period edges', () => {
  it('keeps a pair that straddles the start of the period out of the candidates but counts it', async () => {
    // RED before the fix: the old code had no context, so it did not know the pair existed.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-09-30' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
    ]);
    expect(await pairing.candidates(H.householdId, ...OCTOBER)).toMatchObject({
      candidates: [],
      boundaryPairs: 1,
      period: { from: '2026-10-01', to: '2026-10-31' },
    });
  });

  it('shows the same pair in a period that holds both legs', async () => {
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-09-30' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
    ]);
    expect(await pairing.candidates(H.householdId, ...SEPT_TO_OCT)).toMatchObject({ boundaryPairs: 0 });
    expect((await pairing.candidates(H.householdId, ...SEPT_TO_OCT)).candidates).toHaveLength(1);
  });

  it('marks a pair ambiguous when an outside movement could also take the debit', async () => {
    // RED before the fix: the second credit lies outside the period and was never loaded.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-10-01' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
      { accountId: H.b, amount: '100', date: '2026-09-29' },
    ]);
    const result = await pairing.candidates(H.householdId, ...OCTOBER);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ ambiguous: true });
  });

  it('rejects a period that ends before it starts', async () => {
    const H = await household();
    await expect(pairing.candidates(H.householdId, day('2026-10-31'), day('2026-10-01'))).rejects.toThrow();
  });
});
