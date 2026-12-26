/**
 * IMP-021 / TRC-021: the accents of a statement reach the movement booked from it, whether
 * the bank wrote the file in UTF-8 or in Windows-1252. Real PostgreSQL, synthetic data.
 * The bytes kept and the preview are covered by import-original-bytes.itest.ts; the
 * description of a card payment by import-card-description.itest.ts.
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
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const TEXT = 'date,description,amount\n2026-11-02,PADARIA SÃO JOÃO — Descrição,-4.00\n';

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('accents of an imported statement reach the movement (IMP-021, TRC-021)', () => {
  it.each([
    ['utf-8', 'utf8', TEXT],
    // Windows-1252 has no byte for the dash in latin1: the file of such a bank carries a hyphen.
    ['windows-1252', 'latin1', TEXT.replace('—', '-')],
  ] as const)('books the description of a %s file as written', async (encoding, nodeEncoding, content) => {
    const H = await makeHousehold(prisma, 'ENCODING');
    const accountId = (
      await accounts.create(H.householdId, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '100.00',
      })
    ).id;
    const batch = await imports.createBatch(H.householdId, {
      accountId,
      filename: 'synthetic.csv',
      contentBase64: Buffer.from(content, nodeEncoding).toString('base64'),
      encoding,
      mapping: MAPPING,
    });

    const result = await imports.confirm(H.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: H.expenseCategoryId },
    ]);

    expect(result).toMatchObject({ imported: 1, errors: [] });
    const booked = await prisma.transaction.findFirstOrThrow({ where: { householdId: H.householdId } });
    expect(booked.description).toBe(content.split('\n')[1]!.split(',')[1]);
  });
});
