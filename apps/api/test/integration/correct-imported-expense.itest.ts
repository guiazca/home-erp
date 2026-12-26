/**
 * Financial audit FIN-001: a corrected expense keeps the bank line it came from, so loading the
 * same statement again records nothing. Synthetic data only; disposable `_it` database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const FILE = 'date,description,amount\n2026-11-03,Mercado sintetico,-10.00\n';

const load = (householdId: string, accountId: string) =>
  imports.createBatch(householdId, {
    accountId,
    filename: 'synthetic.csv',
    content: FILE,
    mapping: MAPPING as unknown as Parameters<ImportsService['createBatch']>[1]['mapping'],
  });
const bank = async (h: string) =>
  (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
const activeExpenses = async (householdId: string) =>
  (
    await prisma.transaction.findMany({
      where: { householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' } },
      select: { id: true, postings: { where: { accountId: { not: null } }, select: { amount: true, accountId: true } } },
    })
  ).map((t) => ({ id: t.id, amount: t.postings[0]!.amount.toFixed(2), accountId: t.postings[0]!.accountId }));

/** A household with one imported expense of 10,00 on 03/11. */
async function imported(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const acc = await bank(h);
  const first = await load(h, acc);
  await imports.confirm(
    h,
    first.batchId,
    first.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
  );
  const [original] = await activeExpenses(h);
  const corrected = (change: Record<string, unknown>) =>
    transactions.correct(
      h,
      original!.id,
      {
        accountId: acc,
        categoryId: H.expenseCategoryId,
        amount: '10.00',
        currency: 'EUR',
        date: day('2026-11-03'),
        description: 'Mercado sintetico',
        reason: 'Correção de teste',
        ...change,
      } as Parameters<typeof transactions.correct>[2],
      newId(),
    );
  /** Loads the same file again and confirms every line the preview offers as new. */
  const reload = async () => {
    const again = await load(h, acc);
    const fresh = again.records.filter((r) => r.verdict === 'NEW');
    const result = fresh.length
      ? await imports.confirm(
          h,
          again.batchId,
          fresh.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
        )
      : { imported: 0 };
    return { verdicts: again.records.map((r) => r.verdict), imported: result.imported };
  };
  return { H, h, acc, original: original!, corrected, reload };
}

describe('correcting an imported expense keeps its bank line (FIN-001)', () => {
  it('amount corrected: the same statement again is an exact duplicate and records nothing', async () => {
    const s = await imported('CORR-AMT');
    const { id } = await s.corrected({ amount: '12.00' });

    expect(await s.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
    expect(await activeExpenses(s.h)).toEqual([{ id, amount: '-12.00', accountId: s.acc }]);
  });

  it('date corrected by more than three days: still an exact duplicate', async () => {
    const s = await imported('CORR-DATE');
    const { id } = await s.corrected({ date: day('2026-11-20') });

    expect(await s.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
    expect((await activeExpenses(s.h)).map((e) => e.id)).toEqual([id]);
  });

  it('description corrected: an exact duplicate, no longer a mere doubt', async () => {
    const s = await imported('CORR-DESC');
    await s.corrected({ description: 'Mercado (nome corrigido)' });

    expect(await s.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
  });

  it('account corrected: the statement of the first account does not record the expense again', async () => {
    const s = await imported('CORR-ACC');
    const other = await bank(s.h);
    const { id } = await s.corrected({ accountId: other });

    expect(await s.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
    expect(await activeExpenses(s.h)).toEqual([{ id, amount: '-10.00', accountId: other }]);
  });

  it('corrected twice: the line follows the movement each time', async () => {
    const s = await imported('CORR-TWICE');
    const first = await s.corrected({ amount: '12.00' });
    const second = await transactions.correct(
      s.h,
      first.id,
      {
        accountId: s.acc,
        categoryId: s.H.expenseCategoryId,
        amount: '13.00',
        currency: 'EUR',
        date: day('2026-11-03'),
        description: 'Mercado sintetico',
        reason: 'Segunda correção',
      },
      newId(),
    );

    expect(await s.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
    expect(await activeExpenses(s.h)).toEqual([{ id: second.id, amount: '-13.00', accountId: s.acc }]);
  });

  it('cancelling the corrected expense frees the line again, as cancelling any imported expense does', async () => {
    const s = await imported('CORR-CANCEL');
    const { id } = await s.corrected({ amount: '12.00' });
    await transactions.cancel(s.h, id, 'Anulada no teste', newId());

    const again = await s.reload();
    expect(again.verdicts).toEqual(['NEW']);
    expect(again.imported).toBe(1);
  });

  it('a manual expense that never came from a statement gains no line by being corrected', async () => {
    const H = await makeHousehold(prisma, 'CORR-MANUAL');
    const acc = await bank(H.householdId);
    const base = {
      accountId: acc,
      categoryId: H.expenseCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Manual',
    };
    const manual = await transactions.createExpense(H.householdId, base);
    const { id } = await transactions.correct(H.householdId, manual.id, { ...base, amount: '11.00', reason: 'Valor' }, newId());

    expect(await prisma.importedRecordLink.count({ where: { householdId: H.householdId, transactionId: id } })).toBe(0);
  });

  it('the line is carried inside the household: another household with the same statement is untouched', async () => {
    const a = await imported('CORR-HA');
    const b = await imported('CORR-HB');
    const { id } = await a.corrected({ amount: '12.00' });

    const links = await prisma.importedRecordLink.findMany({ where: { transactionId: id } });
    expect(links.map((l) => l.householdId)).toEqual([a.h]);
    expect(await prisma.importedRecordLink.count({ where: { householdId: b.h } })).toBe(0);
    expect(await b.reload()).toEqual({ verdicts: ['EXACT'], imported: 0 });
  });
});
