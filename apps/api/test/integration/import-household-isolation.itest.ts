/**
 * Household isolation of the import service (#99, PR 1). Negative tests: a
 * second household must never read, confirm, link to or list the imports of the
 * first one, and a refused attempt must leave the first household untouched.
 * Synthetic data only, on a real PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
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
/** The household's own owner sees every account, so these calls test the household boundary only. */
const OWNER = { role: 'OWNER', personId: null };
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };

/** One household with a checking account, a manual expense and an uploaded statement. */
async function world(label: string) {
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
    date: day('2026-11-02'),
    description: 'Despesa manual sintetica',
  });
  const batch = await imports.createBatch(H.householdId, {
    accountId: bank,
    filename: 'synthetic.csv',
    content: 'date,description,amount\n2026-11-03,Loja sintetica,-7.00\n',
    mapping: MAPPING,
  });
  const movements = () => prisma.transaction.count({ where: { householdId: H.householdId } });
  // createBatch names the id `batchId`; a missing id would make every "not found" test pass for the wrong reason.
  expect(batch.batchId).toEqual(expect.any(String));
  return { ...H, bank, manual, batch, batchId: batch.batchId, movements };
}

describe('a second household cannot reach the imports of the first (isolation)', () => {
  it('the preview of another household’s batch is not found', async () => {
    const A = await world('ISO-PREVIEW-A');
    const B = await makeHousehold(prisma, 'ISO-PREVIEW-B');

    await expect(await refusalOf(imports.getPreview(B.householdId, A.batchId, OWNER))).toContain('Importação não encontrada.');
  });

  it('confirming another household’s batch is refused and creates nothing in either household', async () => {
    const A = await world('ISO-CONFIRM-A');
    const B = await makeHousehold(prisma, 'ISO-CONFIRM-B');
    const bMovements = () => prisma.transaction.count({ where: { householdId: B.householdId } });
    const recordId = A.batch.records[0]!.id;
    const beforeA = await A.movements();
    const beforeB = await bMovements();

    await expect(await refusalOf(imports.confirm(B.householdId, A.batchId, [{ recordId, categoryId: B.expenseCategoryId }]))).toContain(
      'Importação não encontrada.',
    );

    expect(await A.movements()).toBe(beforeA);
    expect(await bMovements()).toBe(beforeB);
    const batch = await prisma.importBatch.findUnique({ where: { id: A.batchId }, select: { status: true } });
    expect(batch?.status).not.toBe('CONFIRMED');
  });

  it('confirming a batch with a category of another household is refused and creates no movement', async () => {
    const A = await world('ISO-CAT-A');
    const B = await makeHousehold(prisma, 'ISO-CAT-B');
    const recordId = A.batch.records[0]!.id;
    const beforeA = await A.movements();

    // The batch is A's own; the category belongs to B.
    // The line is refused (kept in errors), not booked: the batch stays open and no movement appears.
    const result = await imports.confirm(A.householdId, A.batchId, [{ recordId, categoryId: B.expenseCategoryId }]);
    expect(result.imported).toBe(0);
    expect(result.errors).toEqual([expect.objectContaining({ recordId, message: 'Categoria não encontrada.' })]);

    expect(await A.movements()).toBe(beforeA);
  });

  it('a batch cannot be created on another household’s account', async () => {
    const A = await world('ISO-ACCOUNT-A');
    const B = await makeHousehold(prisma, 'ISO-ACCOUNT-B');

    await expect(
      await refusalOf(
        imports.createBatch(B.householdId, {
          accountId: A.bank,
          filename: 'synthetic.csv',
          content: 'date,description,amount\n2026-11-03,Loja sintetica,-7.00\n',
          mapping: MAPPING,
        }),
      ),
    ).toContain('Conta não encontrada.');
  });

  it('a line cannot be linked to another household’s manual movement', async () => {
    const A = await world('ISO-LINK-A');
    const B = await world('ISO-LINK-B');
    const recordId = B.batch.records[0]!.id;
    const beforeB = await B.movements();

    // The line is refused (kept in errors), and the other household's movement is not linked.
    const result = await imports.confirm(B.householdId, B.batchId, [{ recordId, linkToTransactionId: A.manual.id }]);
    expect(result.imported).toBe(0);
    expect(result.errors.map((e) => e.recordId)).toEqual([recordId]);

    expect(await B.movements()).toBe(beforeB);
    const aLinks = await prisma.reconciliationMatch.count({ where: { transactionId: A.manual.id } });
    expect(aLinks).toBe(0);
  });

  it('listing shows only the caller’s batches, and another household’s cursor yields nothing', async () => {
    const A = await world('ISO-LIST-A');
    const B = await makeHousehold(prisma, 'ISO-LIST-B');

    const listedB = await imports.list(B.householdId, OWNER);
    expect(listedB.items.map((b) => b.id)).not.toContain(A.batchId);

    const viaCursor = await imports.list(B.householdId, OWNER, { cursor: A.batchId });
    expect(viaCursor).toEqual({ items: [], nextCursor: null });

    const listedA = await imports.list(A.householdId, OWNER);
    expect(listedA.items.map((b) => b.id)).toContain(A.batchId);
  });
});
