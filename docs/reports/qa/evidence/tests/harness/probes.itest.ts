/**
 * QA-001 / tests: behavioural oracles for SURVIVING mutations. Each probe states
 * what the audited code does today; it must PASS on the original and FAIL on the
 * mutant. That proves the mutant is not equivalent (a real gap in the suite) and
 * is the seed of the proposed regression test.
 * Copied into the DISPOSABLE copy only (test/integration/), removed afterwards.
 * Synthetic data only. Expected amounts are written by hand, never computed with
 * application code.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/reports/reports.service';
import { ExchangeRatesService } from '../../src/exchange-rates/exchange-rates.service';
import { roundToCurrency } from '../../src/shared/money';
import { ImportsService } from '../../src/imports/imports.service';
import { RecurringService } from '../../src/recurring/recurring.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
const day = (d: string) => new Date(`${d}T00:00:00Z`);

let A: Awaited<ReturnType<typeof makeHousehold>>;
let B: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  A = await makeHousehold(prisma, 'PROBE-A');
  B = await makeHousehold(prisma, 'PROBE-B');
});
afterAll(async () => {
  await prisma.$disconnect();
});

const account = (h: string, openingBalance = '100.00') =>
  accounts.create(h, { name: `Conta ${Math.round(performance.now() * 1000)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance, openingBalanceDate: day('2026-01-01') } as never);

describe('probes', () => {
  it('P-M01 the ledger refuses a one-cent imbalance', async () => {
    const a = await account(A.householdId);
    await expect(
      ledger.createTransaction({ householdId: A.householdId, kind: 'EXPENSE', description: 'p', date: day('2026-11-10'), postings: [
        { accountId: a.id, amount: '-10.00', currency: 'EUR' },
        { categoryId: A.expenseCategoryId, amount: '10.01', currency: 'EUR' },
      ] }),
    ).rejects.toThrow(/não somam zero/);
  });

  it('P-M03 a tie rounds to even', () => {
    expect(roundToCurrency('0.125', 'EUR').toFixed(2)).toBe('0.12');
  });

  it('P-M07 /reports/balances ignores a cancelled movement', async () => {
    const H = await makeHousehold(prisma, 'PROBE-BAL');
    const a = await account(H.householdId, '100.00');
    const t = await transactions.createExpense(H.householdId, { accountId: a.id, categoryId: H.expenseCategoryId, amount: '30.00', currency: 'EUR', date: day('2026-11-10'), description: 'anulada' });
    await transactions.cancel(H.householdId, t.id, 'probe');
    const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
    const r = await reports.balances(H.householdId, day('2026-11-15'));
    expect(r.netWorth).toBe('100.000000');
  });

  it('P-M08 the ledger itself refuses an account of another household', async () => {
    const mine = await account(A.householdId);
    const foreign = await account(B.householdId);
    await expect(
      ledger.createTransaction({ householdId: A.householdId, kind: 'TRANSFER', description: 'p', date: day('2026-11-10'), postings: [
        { accountId: mine.id, amount: '-1.00', currency: 'EUR' },
        { accountId: foreign.id, amount: '1.00', currency: 'EUR' },
      ] }),
    ).rejects.toThrow(/Conta não encontrada/);
  });

  it('P-M09 the ledger itself refuses a category of another household', async () => {
    const mine = await account(A.householdId);
    await expect(
      ledger.createTransaction({ householdId: A.householdId, kind: 'EXPENSE', description: 'p', date: day('2026-11-10'), postings: [
        { accountId: mine.id, amount: '-1.00', currency: 'EUR' },
        { categoryId: B.expenseCategoryId, amount: '1.00', currency: 'EUR' },
      ] }),
    ).rejects.toThrow(/Categoria não encontrada/);
  });

  const storage = {
    put: () => Promise.resolve(), get: () => Promise.resolve(Buffer.from('')), delete: () => Promise.resolve(),
    exists: () => Promise.resolve(true), checksum: () => Promise.resolve('x'),
  };
  const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);
  const mapping = { date: 'date', description: 'description', amount: 'amount', externalId: 'ref' };

  it('P-M21 the preview marks a line EXACT by bank identifier even when date and text changed', async () => {
    const H = await makeHousehold(prisma, 'PROBE-IMP');
    const a = await account(H.householdId);
    const first = await imports.createBatch(H.householdId, { accountId: a.id, filename: 'a.csv', content: 'date,description,amount,ref\n2026-11-02,Loja sintetica,-5.00,REF-QA-1\n', mapping });
    await imports.confirm(H.householdId, first.batchId, [{ recordId: first.records[0]!.id, categoryId: H.expenseCategoryId }]);
    const again = await imports.createBatch(H.householdId, { accountId: a.id, filename: 'b.csv', content: 'date,description,amount,ref\n2026-11-20,Texto reescrito pelo banco,-5.00,REF-QA-1\n', mapping });
    expect(again.records[0]!.verdict).toBe('EXACT');
  });

  it('P-M24 two simultaneous "separate movement" confirmations create one movement and report no line error', async () => {
    const H = await makeHousehold(prisma, 'PROBE-CLAIM');
    const a = await account(H.householdId);
    const results: unknown[] = [];
    let errors = 0;
    let imported = 0;
    for (let round = 0; round < 5; round++) {
      const batch = await imports.createBatch(H.householdId, { accountId: a.id, filename: 'c.csv', content: `date,description,amount,ref\n2026-11-0${round + 1},Linha ${round},-7.00,\n`, mapping });
      const selection = [{ recordId: batch.records[0]!.id, categoryId: H.expenseCategoryId, separateMovement: true }];
      const pair = await Promise.allSettled([imports.confirm(H.householdId, batch.batchId, selection), imports.confirm(H.householdId, batch.batchId, selection)]);
      for (const r of pair) {
        if (r.status === 'fulfilled') {
          errors += r.value.errors.length;
          imported += r.value.imported;
          results.push(r.value);
        } else {
          // A rejected confirmation is a failure of the whole request.
          errors += 1;
          const e = r.reason as { code?: string; status?: number; message: string };
          results.push(`REJECTED code=${e.code ?? '-'} status=${e.status ?? '-'} ${e.message.trim().split('\n').pop()!.slice(0, 160)}`);
        }
      }
    }
    process.stdout.write(`P-M24 detail: ${JSON.stringify(results).slice(0, 900)}\n`);
    expect(await prisma.posting.count({ where: { accountId: a.id } })).toBe(5);
    expect(imported).toBe(5);
    expect(errors).toBe(0);
  });

  it('P-M43 a charge is not reported missing on the last day of its tolerance', async () => {
    const H = await makeHousehold(prisma, 'PROBE-TOL');
    const a = await account(H.householdId, '5000.00');
    const recurring = new RecurringService(prisma);
    const rule = await recurring.create(H.householdId, { name: 'Renda sintetica', accountId: a.id, categoryId: H.expenseCategoryId, expectedAmount: '800', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 5, startDate: day('2027-01-01'), toleranceDays: 3 });
    const first = (await prisma.expectedCharge.findMany({ where: { ruleId: rule.id }, orderBy: { dueDate: 'asc' } }))[0]!;
    const plus = (days: number) => new Date(first.dueDate.getTime() + days * 86_400_000);
    expect(await recurring.detectMissingCharges(H.householdId, plus(3))).toBe(0);
    expect(await recurring.detectMissingCharges(H.householdId, plus(4))).toBe(1);
  });
});
