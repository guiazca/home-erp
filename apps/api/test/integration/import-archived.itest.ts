import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { refusalOf } from './refusal-text';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
// O armazenamento de ficheiros não é o que se testa aqui: memória.
const blobs = new Map<string, Buffer>();
const storage = {
  put: (h: string, k: string, d: Buffer) => Promise.resolve(void blobs.set(`${h}/${k}`, d)),
  get: (h: string, k: string) => Promise.resolve(blobs.get(`${h}/${k}`)!),
  delete: (h: string, k: string) => Promise.resolve(void blobs.delete(`${h}/${k}`)),
  exists: (h: string, k: string) => Promise.resolve(blobs.has(`${h}/${k}`)),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

let H: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'IMP');
});
afterAll(async () => {
  await prisma.$disconnect();
});

const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
let n = 0;
const csv = () => `date,description,amount\n2026-11-0${(n % 8) + 1},Loja sintetica ${++n},-5.00\n`;
const newAccount = () =>
  accounts.create(H.householdId, { name: 'Conta CSV', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00' });
const preview = (accountId: string) =>
  imports.createBatch(H.householdId, { accountId, filename: 'x.csv', content: csv(), mapping: MAPPING });
const postingCount = (accountId: string) => prisma.posting.count({ where: { accountId } });

describe('CSV import vs archived accounts (PostgreSQL)', () => {
  it('works on an active account (control)', async () => {
    const acc = await newAccount();
    const batch = await preview(acc.id);
    const result = await imports.confirm(
      H.householdId,
      batch.batchId,
      batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
    );
    expect(result.imported).toBe(1);
    expect(await postingCount(acc.id)).toBe(1);
  });

  it('refuses to preview into an archived account and stores nothing', async () => {
    const acc = await newAccount();
    await accounts.archive(H.householdId, acc.id);
    const before = await prisma.importBatch.count({ where: { householdId: H.householdId } });
    await expect(await refusalOf(preview(acc.id))).toMatch(/arquivada/);
    expect(await prisma.importBatch.count({ where: { householdId: H.householdId } })).toBe(before);
  });

  it('refuses to confirm a batch previewed before the account was archived; nothing is imported', async () => {
    const acc = await newAccount();
    const batch = await preview(acc.id);
    await accounts.archive(H.householdId, acc.id);
    await expect(
      await refusalOf(
        imports.confirm(
          H.householdId,
          batch.batchId,
          batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
        ),
      ),
    ).toMatch(/arquivada/);
    expect(await postingCount(acc.id)).toBe(0);
    const b = await prisma.importBatch.findUniqueOrThrow({ where: { id: batch.batchId } });
    expect(b.status).not.toBe('CONFIRMED');

    // Reativar permite concluir a mesma importação.
    await accounts.reactivate(H.householdId, acc.id);
    const result = await imports.confirm(
      H.householdId,
      batch.batchId,
      batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
    );
    expect(result.imported).toBe(1);
  });
});
