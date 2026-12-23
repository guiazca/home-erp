/**
 * The statement kept is the file the person sent, byte for byte, and its checksum is
 * the checksum of those bytes; a file read as Windows-1252 says so (IMP-021). Real
 * PostgreSQL and a storage that keeps what it is given. Synthetic data only.
 */
import { createHash } from 'node:crypto';
import { refusalOf } from './refusal-text';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const kept = new Map<string, Buffer>();
const storage = {
  put: (_h: string, key: string, bytes: Buffer) => {
    kept.set(key, Buffer.from(bytes));
    return Promise.resolve();
  },
  get: (_h: string, key: string) => Promise.resolve(kept.get(key)!),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const fileOf = async (batchId: string) => {
  const { fileId } = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId }, select: { fileId: true } });
  return prisma.fileObject.findUniqueOrThrow({ where: { id: fileId! } });
};

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function household(label: string) {
  const H = await makeHousehold(prisma, label);
  const accountId = (
    await accounts.create(H.householdId, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '100.00',
    })
  ).id;
  return { ...H, accountId };
}

describe('the original bytes of a statement are kept (IMP-021)', () => {
  it('keeps a UTF-8 file with BOM and CRLF byte for byte, and checksums those bytes', async () => {
    const H = await household('BYTES-UTF8');
    const text = 'date,description,amount\r\n2026-11-02,Saldo — Dívida\r\n';
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
    const batch = await imports.createBatch(H.householdId, {
      accountId: H.accountId,
      filename: 'synthetic.csv',
      contentBase64: bytes.toString('base64'),
      encoding: 'utf-8',
      mapping: MAPPING,
    });
    const file = await fileOf(batch.batchId);
    expect(file.sha256).toBe(sha(bytes));
    expect(file.textEncoding).toBe('utf-8');
    expect(kept.get(file.storageKey)!.equals(bytes)).toBe(true);
    // The description the person sees is the one the bytes carry, accents included.
    expect(batch.records[0]!.description).toBe('Saldo — Dívida');
  });

  it('reads a Windows-1252 file, says so, and shows the accents when the batch is read back', async () => {
    const H = await household('BYTES-1252');
    const bytes = Buffer.from('date,description,amount\n2026-11-02,Café Central,-5.00\n', 'latin1');
    const batch = await imports.createBatch(H.householdId, {
      accountId: H.accountId,
      filename: 'synthetic.csv',
      contentBase64: bytes.toString('base64'),
      encoding: 'windows-1252',
      mapping: MAPPING,
    });
    const file = await fileOf(batch.batchId);
    expect(file.textEncoding).toBe('windows-1252');
    expect(file.sha256).toBe(sha(bytes));
    const page = await imports.getPreview(H.householdId, batch.batchId, { role: 'OWNER', personId: null });
    expect(page.records[0]).toMatchObject({ description: 'Café Central', errors: [] });
  });

  it('refuses text that does not match its bytes, a non-UTF-8 file read as UTF-8, and UTF-16', async () => {
    const H = await household('BYTES-REFUSED');
    const base = { accountId: H.accountId, filename: 'synthetic.csv', mapping: MAPPING };
    const bytes = Buffer.from('date,description,amount\n2026-11-02,Loja,-5.00\n', 'utf8');
    await expect(
      await refusalOf(
        imports.createBatch(H.householdId, {
          ...base,
          content: 'date,description,amount\n2026-11-02,Outra loja,-5.00\n',
          contentBase64: bytes.toString('base64'),
          encoding: 'utf-8',
        }),
      ),
    ).toContain('O texto enviado não corresponde ao ficheiro original.');
    await expect(
      await refusalOf(
        imports.createBatch(H.householdId, {
          ...base,
          contentBase64: Buffer.from('2026-11-02,Café,-5\n', 'latin1').toString('base64'),
          encoding: 'utf-8',
        }),
      ),
    ).toContain('não é UTF-8 válido');
    await expect(
      await refusalOf(
        imports.createBatch(H.householdId, {
          ...base,
          contentBase64: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('date', 'utf16le')]).toString('base64'),
          encoding: 'utf-8',
        }),
      ),
    ).toContain('UTF-16');
  });
});
