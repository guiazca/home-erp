/**
 * The reason a confirmation did not import a line is stored on the line and read back
 * from the batch's history (TRC-008), on a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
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

async function world() {
  const H = await makeHousehold(prisma, 'REFUSAL');
  const bank = (
    await accounts.create(H.householdId, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '100.00',
    })
  ).id;
  const batch = await imports.createBatch(H.householdId, {
    accountId: bank,
    filename: 'synthetic.csv',
    content: 'date,description,amount\n2026-11-02,Loja A,-5.00\n2026-11-03,Loja B,-6.00\n2026-11-04,Loja C,-7.00\n',
    mapping: { date: 'date', description: 'description', amount: 'amount' },
  });
  const [a, b, c] = batch.records;
  const line = (recordId: string) =>
    prisma.importedRecord.findUniqueOrThrow({
      where: { id: recordId },
      select: { refusal: true, refusalReason: true, isImported: true },
    });
  return { ...H, batchId: batch.batchId, ids: { a: a!.id, b: b!.id, c: c!.id }, line };
}

describe('the reason of a line not imported is stored and shown (TRC-008)', () => {
  it('keeps the refusal and the skip per line, clears them once the line is booked', async () => {
    const W = await world();
    const { a, b, c } = W.ids;
    const categoryId = W.expenseCategoryId;

    // b has no category: refused. a and c book.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: a, categoryId }, { recordId: b }, { recordId: c, categoryId }]);
    expect(await W.line(b)).toMatchObject({
      refusal: 'REFUSED',
      refusalReason: JSON.stringify({ code: 'IMPORT_CATEGORY_REQUIRED' }),
      isImported: false,
    });
    expect(await W.line(a)).toMatchObject({ refusal: null, isImported: true });

    // Confirming a again (already imported, so skipped) together with b (still refused).
    // Refusals keep the batch open for a retry; a confirmation with no refusals closes it.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: a, categoryId }, { recordId: b }]);
    expect(await W.line(a)).toMatchObject({ refusal: 'SKIPPED', isImported: true });
    expect(await W.line(b)).toMatchObject({ refusal: 'REFUSED', isImported: false });

    // The history, read back later, shows b's reason and a movement for a.
    const page = await imports.getPreview(W.householdId, W.batchId, { role: 'OWNER', personId: null });
    const byId = new Map(page.records.map((r) => [r.id, r.destination]));
    expect(byId.get(b)).toMatchObject({
      imported: false,
      transaction: null,
      refusal: { kind: 'REFUSED', reason: { code: 'IMPORT_CATEGORY_REQUIRED' } },
    });
    expect(byId.get(a)).toMatchObject({ imported: true, refusal: null });
    expect(byId.get(c)).toMatchObject({ imported: true, refusal: null });

    // Correcting b and confirming it books it; the stored reason goes away.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: b, categoryId }]);
    expect(await prisma.importBatch.findUniqueOrThrow({ where: { id: W.batchId }, select: { status: true } })).toMatchObject({
      status: 'CONFIRMED',
    });
    expect(await W.line(b)).toMatchObject({ refusal: null, refusalReason: null, isImported: true });
  });

  it('keeps the batch open while a refused line is still not imported', async () => {
    const W = await world();
    const { a, b } = W.ids;
    const categoryId = W.expenseCategoryId;
    const status = async () => (await prisma.importBatch.findUniqueOrThrow({ where: { id: W.batchId }, select: { status: true } })).status;

    // b is refused; a books.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: a, categoryId }, { recordId: b }]);
    expect(await status()).toBe('PREVIEWED');

    // Only the already-imported a is confirmed again: nothing fails now, but b is still refused.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: a, categoryId }]);
    expect(await W.line(b)).toMatchObject({ refusal: 'REFUSED', isImported: false });
    expect(await status()).toBe('PREVIEWED');

    // Correcting b books it: no refused line is left, so the batch closes.
    await imports.confirm(W.householdId, W.batchId, [{ recordId: b, categoryId }]);
    expect(await W.line(b)).toMatchObject({ refusal: null, isImported: true });
    expect(await status()).toBe('CONFIRMED');
  });

  it('never shows a batch of another household', async () => {
    const W = await world();
    const other = await makeHousehold(prisma, 'REFUSAL-OTHER');
    await expect(imports.getPreview(other.householdId, W.batchId, { role: 'OWNER', personId: null })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
