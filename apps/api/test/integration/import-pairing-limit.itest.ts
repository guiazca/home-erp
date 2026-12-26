/**
 * IMP-020 and DE-12: transfer pairing analyses a chosen period in full, keeps
 * movements just outside it as context (so boundary pairs are counted, not
 * lost, and ambiguity is judged on the whole neighbourhood), and flags an
 * incomplete analysis instead of presenting it as complete. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);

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
    (
      await accounts.create(H.householdId, {
        name: `${name} ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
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
    expect(await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER)).toMatchObject({
      truncated: false,
      limit: 2000,
    });
  });

  it('says that movements of the period were left out, only for the household concerned', async () => {
    const over = await household();
    await insert(over, bulkExpenses(over.a, 2001, '2026-10-15'));
    const small = await household();
    await insert(small, bulkExpenses(small.a, 1, '2026-10-15'));
    expect(await pairing.candidates(over.householdId, { role: 'OWNER', personId: null }, ...OCTOBER)).toMatchObject({
      truncated: true,
      limit: 2000,
      candidates: [],
    });
    expect(await pairing.candidates(small.householdId, { role: 'OWNER', personId: null }, ...OCTOBER)).toMatchObject({
      truncated: false,
      limit: 2000,
    });
  });

  it('does not show a pair that fell outside the analysed movements, and says the result is partial', async () => {
    // The period is read most recent first: the oldest pair falls outside the 2000 analysed, so it is not listed.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-50', date: '2026-10-01' },
      { accountId: H.b, amount: '50', date: '2026-10-02' },
      ...bulkExpenses(H.a, 2001, '2026-10-15'),
    ]);
    expect(await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER)).toMatchObject({
      truncated: true,
      candidates: [],
      boundaryPairs: null,
    });
  });

  it('shows the pairs it did analyse when the period is over the limit, flagged as partial', async () => {
    // The newest movements are analysed, so the pair (10/10 -> 10/11) is listed, and the analysis is flagged partial.
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-10-01'),
      { accountId: H.a, amount: '-100', date: '2026-10-10' },
      { accountId: H.b, amount: '100', date: '2026-10-11' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: true, boundaryPairs: null, limit: 2000 });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ debit: { amount: '-100.000000' }, credit: { amount: '100.000000' } });
    expect(typeof result.analysisNote).toBe('string');
    expect(result.analysisNote).toMatch(/parcial/);
  });

  it('analyses a full period even when the household has many movements outside it', async () => {
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-09-10'),
      { accountId: H.a, amount: '-50', date: '2026-10-20' },
      { accountId: H.b, amount: '50', date: '2026-10-20' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: false });
    expect(result.candidates).toHaveLength(1);
  });

  it('keeps the pairs inside the period when the edge context exceeds the limit, flagged as partial', async () => {
    // Edge movements never make a listed pair disappear: the in-period pair is still shown,
    // and the analysis is flagged partial because the margin before the period was cut.
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2001, '2026-09-29'),
      { accountId: H.a, amount: '-50', date: '2026-10-10' },
      { accountId: H.b, amount: '50', date: '2026-10-10' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: true, boundaryPairs: null });
    expect(result.candidates).toHaveLength(1);
  });

  it('marks a pair ambiguous when a cut edge movement could also take its credit', async () => {
    // The 30/09 credit is a margin movement that competes for the 01/10 debit (2 days apart), so the
    // pair is ambiguous. The margin before the period is also cut (2001 movements), so it is partial.
    const H = await household();
    await insert(H, [
      ...bulkExpenses(H.a, 2000, '2026-09-26'),
      { accountId: H.b, amount: '100', date: '2026-09-30' },
      { accountId: H.a, amount: '-100', date: '2026-10-01' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: true, boundaryPairs: null });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ ambiguous: true });
  });

  it('marks a pair ambiguous when a cut movement of the period could take one of its legs', async () => {
    // The period is read newest first and is cut after 2000 movements: the 05/10 credit and the
    // 04/10 debit are the last analysed, and the 03/10 credit (hidden) could also take the debit.
    // The pair is listed, but ambiguous, because a movement near the cut is not analysed.
    const H = await household();
    await insert(H, [
      { accountId: H.b, amount: '100', date: '2026-10-03' },
      { accountId: H.a, amount: '-100', date: '2026-10-04' },
      { accountId: H.b, amount: '100', date: '2026-10-05' },
      ...bulkExpenses(H.a, 1998, '2026-10-20'),
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: true, boundaryPairs: null });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ ambiguous: true });
  });

  it('never counts boundary pairs in a partial analysis, even when the boundary pair was loaded', async () => {
    // A real pair across the start of the period (30/09 -> 01/10) is loaded as context,
    // but the analysis is partial: boundaryPairs stays null, not a guessed count.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-09-30' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
      ...bulkExpenses(H.a, 2001, '2026-10-15'),
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result).toMatchObject({ truncated: true, boundaryPairs: null });
  });
});

describe('transfer candidates at the period edges', () => {
  it('keeps a pair that straddles the start of the period out of the candidates but counts it', async () => {
    // The margin before the period is loaded as context, so the straddling pair is counted, not listed.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-09-30' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
    ]);
    expect(await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER)).toMatchObject({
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
    expect(await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...SEPT_TO_OCT)).toMatchObject({ boundaryPairs: 0 });
    expect((await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...SEPT_TO_OCT)).candidates).toHaveLength(1);
  });

  it('marks a pair ambiguous when a movement in the margin could also take its debit', async () => {
    // RED before the fix: the 29/09 credit is a margin movement, and ambiguity was judged on the
    // period alone, so the 01/10 debit looked safe. The margin competitor must make it ambiguous.
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-10-01' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
      { accountId: H.b, amount: '100', date: '2026-09-29' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ ambiguous: true });
    // The 29/09 credit still counts as a pair across the boundary, not as a candidate.
    expect(result.boundaryPairs).toBe(1);
  });

  it('does not mark a pair ambiguous for a margin movement that cannot pair with it', async () => {
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-10-01' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
      { accountId: H.b, amount: '50', date: '2026-09-29' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ ambiguous: false });
    expect(result.boundaryPairs).toBe(0);
  });

  it('marks a pair ambiguous when two movements inside the period could take the debit', async () => {
    const H = await household();
    await insert(H, [
      { accountId: H.a, amount: '-100', date: '2026-10-01' },
      { accountId: H.b, amount: '100', date: '2026-10-02' },
      { accountId: H.b, amount: '100', date: '2026-10-03' },
    ]);
    const result = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, ...OCTOBER);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates.every((c) => c.ambiguous)).toBe(true);
  });

  it('rejects a period that ends before it starts', async () => {
    const H = await household();
    await expect(
      pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, day('2026-10-31'), day('2026-10-01')),
    ).rejects.toThrow(BadRequestException);
  });
});
