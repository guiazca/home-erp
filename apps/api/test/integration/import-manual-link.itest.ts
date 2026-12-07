/**
 * Linking an imported line to a manual movement already recorded (#123, DE-11), on
 * a real PostgreSQL. Synthetic data only: the link never creates a second
 * movement, never changes the balance, and refuses what does not match.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/imports/imports.service';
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

/** Confirmed links made by an import in one household (the table has no household column). */
const linksOf = async (householdId: string) =>
  prisma.reconciliationMatch.count({
    where: {
      transactionId: { in: (await prisma.transaction.findMany({ where: { householdId }, select: { id: true } })).map((t) => t.id) },
      scoreDetail: { path: ['source'], equals: 'import-link' },
    },
  });

/** A checking account with one manual expense, and a statement file with the line to link. */
async function world(label: string, manualDate: string, statementLine: string) {
  const H = await makeHousehold(prisma, label);
  const bank = (
    await accounts.create(H.householdId, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const manual = await transactions.createExpense(H.householdId, {
    accountId: bank,
    categoryId: H.expenseCategoryId,
    amount: '5',
    currency: 'EUR',
    date: day(manualDate),
    description: 'Despesa manual sintetica',
  });
  const load = (content: string) =>
    imports.createBatch(H.householdId, {
      accountId: bank,
      filename: 'synthetic.csv',
      content: `date,description,amount\n${content}\n`,
      mapping: MAPPING,
    });
  const batch = await load(statementLine);
  const movements = () => prisma.transaction.count({ where: { householdId: H.householdId } });
  const balance = () => ledger.accountBalance(H.householdId, bank);
  return { ...H, bank, manual, batch, load, movements, balance };
}

describe('the preview offers the manual movement to compare (#123)', () => {
  it('shows its date, description and amount, and suggests no link without a match', async () => {
    const W = await world('LINK-PREVIEW', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    const line = W.batch.records[0]!;

    expect(line.linkCandidate).toMatchObject({
      transactionId: W.manual.id,
      ambiguous: false,
      movement: { date: '2026-11-02', description: 'Despesa manual sintetica', amount: '-5.000000', currency: 'EUR' },
    });
  });
});

describe('linking a line to the manual movement (#123)', () => {
  it('books no second movement, leaves the balance unchanged, and records the link', async () => {
    const W = await world('LINK-ONE', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    const line = W.batch.records[0]!;
    const before = { movements: await W.movements(), balance: await W.balance() };

    const result = await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: line.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.errors).toEqual([]);
    expect(await W.movements()).toBe(before.movements);
    expect(await W.balance()).toBe(before.balance);
    const link = await prisma.reconciliationMatch.findFirstOrThrow({
      where: { transactionId: W.manual.id, isConfirmed: true },
    });
    expect(link.scoreDetail).toMatchObject({ source: 'import-link', importedRecordId: line.id });
    expect(
      await prisma.auditEvent.count({
        where: { householdId: W.householdId, action: 'import.line_confirmed', reason: `importedRecord=${line.id}` },
      }),
    ).toBe(1);
  });

  it('does not import the same line twice when the statement is loaded again', async () => {
    const W = await world('LINK-REIMPORT', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: W.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);
    const movements = await W.movements();

    const again = await W.load('2026-11-03,Loja sintetica,-5.00');
    const repeated = again.records[0]!;
    const result = await imports.confirm(W.householdId, again.batchId, [
      { recordId: repeated.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors.length + result.skippedLines.length).toBeGreaterThan(0);
    expect(await W.movements()).toBe(movements);
  });

  it('refuses a link to a movement of another amount, and writes nothing', async () => {
    const W = await world('LINK-AMOUNT', '2026-11-02', '2026-11-03,Loja sintetica,-7.00');
    const before = await W.movements();

    const result = await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: W.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(await W.movements()).toBe(before);
    expect(await prisma.reconciliationMatch.count({ where: { transactionId: W.manual.id } })).toBe(0);
  });

  it('refuses a link to a movement more than five days away', async () => {
    const W = await world('LINK-DATES', '2026-10-20', '2026-11-03,Loja sintetica,-5.00');

    const result = await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: W.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors[0]!.message).toMatch(/mais de 5 dias/);
  });

  it('refuses a link from another household to this household\'s movement, and writes nothing', async () => {
    const W = await world('LINK-OWNER', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    // The other household has its own account, statement and line; it aims at W's movement.
    const S = await world('LINK-STRANGER', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    const before = await W.movements();

    const result = await imports.confirm(S.householdId, S.batch.batchId, [
      { recordId: S.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(await W.movements()).toBe(before);
    expect(await linksOf(W.householdId)).toBe(0);
  });
});

describe('ambiguous candidates are never linked automatically (#123)', () => {
  it('flags two equal movements at the same distance, and links nothing without a choice', async () => {
    const W = await world('LINK-AMBIG', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    // A second equal movement, as close to the line as the first one.
    await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '5',
      currency: 'EUR',
      date: day('2026-11-02'),
      description: 'Outra despesa manual sintetica',
    });
    const batch = await W.load('2026-11-03,Loja sintetica,-5.00');
    expect(batch.records[0]!.linkCandidate).toMatchObject({ ambiguous: true });

    const movements = await W.movements();
    const result = await imports.confirm(W.householdId, batch.batchId, []);

    expect(result.imported).toBe(0);
    expect(await W.movements()).toBe(movements);
    expect(await linksOf(W.householdId)).toBe(0);
  });
});

describe('a link keeps the movement as it was, and never takes a line already imported (#123)', () => {
  it('leaves the movement, its postings and its category unchanged after a link', async () => {
    const W = await world('LINK-KEEP', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    const snapshot = async () => ({
      tx: await prisma.transaction.findUniqueOrThrow({ where: { id: W.manual.id }, select: { description: true, date: true, status: true } }),
      postings: await prisma.posting.findMany({
        where: { transactionId: W.manual.id },
        select: { accountId: true, categoryId: true, amount: true, currency: true },
        orderBy: { id: 'asc' },
      }),
    });
    const before = await snapshot();

    const result = await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: W.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);

    expect(result.errors).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it('does not link a second copy of a line already imported to another movement of the same amount', async () => {
    const W = await world('LINK-COPY', '2026-11-02', '2026-11-03,Loja sintetica,-5.00');
    const second = await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '5',
      currency: 'EUR',
      date: day('2026-11-02'),
      description: 'Despesa manual sintetica dois',
    });
    // Two previews of the same statement, both made before either is confirmed.
    const again = await W.load('2026-11-03,Loja sintetica,-5.00');

    const first = await imports.confirm(W.householdId, W.batch.batchId, [
      { recordId: W.batch.records[0]!.id, linkToTransactionId: W.manual.id },
    ]);
    const movements = await W.movements();
    const balance = await W.balance();
    const copy = await imports.confirm(W.householdId, again.batchId, [
      { recordId: again.records[0]!.id, linkToTransactionId: second.id },
    ]);

    expect(first.imported).toBe(1);
    expect(copy.imported).toBe(0);
    expect(await prisma.reconciliationMatch.count({ where: { transactionId: second.id, isConfirmed: true } })).toBe(0);
    expect(await linksOf(W.householdId)).toBe(1);
    expect(await W.movements()).toBe(movements);
    expect(await W.balance()).toBe(balance);
  });
});
