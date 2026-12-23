import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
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
  H = await makeHousehold(prisma, 'IMPI');
});
afterAll(async () => {
  await prisma.$disconnect();
});

const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
let n = 0;
const csv = () =>
  `date,description,amount\n2026-11-0${(n % 8) + 1},Loja sintetica ${++n},-5.00\n2026-11-0${(n % 8) + 1},Reembolso sintetico ${++n},7.00\n`;
const setup = async () => {
  const acc = await accounts.create(H.householdId, {
    name: 'Conta',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '100.00',
  });
  const batch = await imports.createBatch(H.householdId, { accountId: acc.id, filename: 'x.csv', content: csv(), mapping: MAPPING });
  return { acc, batch };
};

describe('import confirmation integrity (PostgreSQL)', () => {
  it('two simultaneous confirmations import each record exactly once and neither fails with a server error', async () => {
    const { acc, batch } = await setup();
    const selections = batch.records.map((r) => ({
      recordId: r.id,
      categoryId: Number(r.amount) < 0 ? H.expenseCategoryId : H.incomeCategoryId,
    }));
    const results = await Promise.allSettled([
      imports.confirm(H.householdId, batch.batchId, selections),
      imports.confirm(H.householdId, batch.batchId, selections),
    ]);
    // Nenhuma pode rebentar com um erro interno (violação de unicidade).
    for (const r of results) {
      if (r.status === 'rejected') expect((r.reason as { status?: number }).status).toBeLessThan(500);
    }
    expect(await prisma.posting.count({ where: { accountId: acc.id } })).toBe(2);
    expect(await prisma.transaction.count({ where: { householdId: H.householdId, importedRecord: { batchId: batch.batchId } } })).toBe(2);
  });
});
