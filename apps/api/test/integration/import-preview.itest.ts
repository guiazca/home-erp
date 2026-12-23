/**
 * Reading a preview again keeps every line error, and a line with errors is not
 * confirmable (QA-001 IMP-018) on a real PostgreSQL. Synthetic data only.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import type { Reason } from '../../src/modules/finance/imports/reason';

const { prisma, ledger, accounts, cards, transactions } = connect();
const blobs = new Map<string, Buffer>();
const storage = {
  put: (h: string, k: string, d: Buffer) => Promise.resolve(void blobs.set(`${h}/${k}`, d)),
  get: (h: string, k: string) => {
    const blob = blobs.get(`${h}/${k}`);
    return blob ? Promise.resolve(blob) : Promise.reject(new Error('missing blob'));
  },
  delete: (h: string, k: string) => Promise.resolve(void blobs.delete(`${h}/${k}`)),
  exists: (h: string, k: string) => Promise.resolve(blobs.has(`${h}/${k}`)),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

let H: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'IMP018');
});
afterAll(async () => {
  await prisma.$disconnect();
});

const CONTENT = [
  'date;description;amount;currency;id', // 1
  '01/10/2026;VALIDA;-1,00;EUR;1', // 2
  '02/10/2026;;-2,00;EUR;2', // 3: empty description, date and amount read
  '03/10/2026;OUTRA MOEDA;-3,00;USD;3', // 4
  'ontem;DATA ERRADA;-4,00;EUR;4', // 5
  '05/10/2026;SEPARADOR; A MAIS;-5,00;EUR;5', // 6: refused by the reader
  '',
].join('\n');

const upload = async () => {
  const account = await accounts.create(H.householdId, {
    name: `Conta ${blobs.size}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '100.00',
  });
  return imports.createBatch(H.householdId, {
    accountId: account.id,
    filename: 'synthetic.csv',
    content: CONTENT,
    mapping: {
      date: 'date',
      description: 'description',
      amount: 'amount',
      currency: 'currency',
      externalId: 'id',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    },
  });
};
const errorsOf = (records: Array<{ lineNumber: number; errors: Reason[] }>) => records.map((r) => [r.lineNumber, r.errors]);

describe('reading a preview again (IMP-018)', () => {
  it('reports the same line errors as the first preview', async () => {
    const batch = await upload();
    expect(batch.records.filter((r) => r.errors.length > 0).map((r) => r.lineNumber)).toEqual([3, 4, 5, 6]);
    const again = await imports.getPreview(H.householdId, batch.batchId, { role: 'OWNER', personId: null });
    expect(errorsOf(again.records)).toEqual(errorsOf(batch.records));
  });

  it('still marks every line that cannot be imported when the original file is unavailable', async () => {
    const batch = await upload();
    blobs.clear();
    const again = await imports.getPreview(H.householdId, batch.batchId, { role: 'OWNER', personId: null });
    expect(again.records.filter((r) => r.errors.length > 0).map((r) => r.lineNumber)).toEqual([3, 4, 5, 6]);
  });

  it('falls back to the stored values when the current reader rejects the stored file', async () => {
    const batch = await upload();
    // As an old batch whose file today's reader no longer accepts.
    const stored = await prisma.importBatch.findUniqueOrThrow({ where: { id: batch.batchId } });
    const file = await prisma.fileObject.findUniqueOrThrow({ where: { id: stored.fileId! } });
    const rejected = Buffer.from(`${Array.from({ length: 500 }, (_, i) => `c${i}`).join(';')}\n${'x;'.repeat(499)}x\n`);
    await prisma.fileObject.update({
      where: { id: file.id },
      data: { sha256: createHash('sha256').update(rejected.toString('utf8')).digest('hex') },
    });
    blobs.set(`${H.householdId}/${file.storageKey}`, rejected);

    const again = await imports.getPreview(H.householdId, batch.batchId, { role: 'OWNER', personId: null });
    expect(again.records.filter((r) => r.errors.length > 0).map((r) => r.lineNumber)).toEqual([3, 4, 5, 6]);
  });

  it('refuses at confirmation every line the preview showed with errors', async () => {
    const batch = await upload();
    const result = await imports.confirm(
      H.householdId,
      batch.batchId,
      batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId })),
    );
    expect(result.imported).toBe(1);
    expect(result.errors.map((e) => e.recordId).sort()).toEqual(
      batch.records
        .filter((r) => r.errors.length > 0)
        .map((r) => r.id)
        .sort(),
    );
  });
});
