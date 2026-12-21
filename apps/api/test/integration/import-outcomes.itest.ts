/**
 * Every selection of a confirmation has an outcome, and a confirmation cut in
 * the middle leaves nothing uncounted (QA-001 IMP-011, IMP-014, the counter of
 * TRC-020) on a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { refusalOf } from './refusal-text';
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

async function world(label: string, ...lines: string[]) {
  const H = await makeHousehold(prisma, label);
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
    content: `date,description,amount\n${lines.join('\n')}\n`,
    mapping: { date: 'date', description: 'description', amount: 'amount' },
  });
  const selections = batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId }));
  const stored = () => prisma.importBatch.findUniqueOrThrow({ where: { id: batch.batchId } });
  const audited = (action: string) => prisma.auditEvent.count({ where: { householdId: H.householdId, action } });
  const movements = () =>
    prisma.transaction.count({ where: { householdId: H.householdId, importedRecord: { batchId: batch.batchId } } });
  return { ...H, bank, batch, selections, stored, audited, movements };
}

const THREE = ['2026-11-02,Loja A,-5.00', '2026-11-03,Loja B,-6.00', '2026-11-04,Loja C,-7.00'];

describe('every selection has an outcome (IMP-011)', () => {
  it('accounts for each one: booked, refused with a reason, or already imported', async () => {
    const W = await world('OUT-ALL', ...THREE);
    const [a, b, c] = W.selections;

    const result = await imports.confirm(W.householdId, W.batch.batchId, [
      a!,
      a!,
      { recordId: b!.recordId } as never,
      { recordId: c!.recordId, linkToTransactionId: newId() } as never,
      { recordId: newId(), categoryId: W.expenseCategoryId },
    ]);

    expect(result).toMatchObject({ imported: 1, skipped: 4 });
    expect(result.errors).toHaveLength(3);
    expect(result.errors.every((e) => e.message.length > 0)).toBe(true);
    expect(result.skippedLines).toEqual([{ recordId: a!.recordId, reason: expect.objectContaining({ code: 'IMPORT_REASON_ALREADY_IMPORTED' }) }]);
    expect((await W.stored()).status).toBe('PREVIEWED');
  });

  it('gives the second of two lines linked to one movement a reason', async () => {
    const W = await world('OUT-LINK', '2026-11-02,Loja A,-5.00', '2026-11-02,Loja B,-5.00');
    const manual = await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '5',
      currency: 'EUR',
      date: new Date('2026-11-02T00:00:00.000Z'),
      description: 'Despesa manual',
    });

    const result = await imports.confirm(
      W.householdId,
      W.batch.batchId,
      W.batch.records.map((r) => ({ recordId: r.id, linkToTransactionId: manual.id })),
    );

    expect(result).toMatchObject({ imported: 1, skipped: 1, skippedLines: [] });
    expect(result.errors[0]!.message).toMatch(/Não é possível ligar/);
    expect((await W.stored()).importedRecords).toBe(1);
    expect(await W.audited('import.line_confirmed')).toBe(1);
  });

  it('does not close the batch on an empty confirmation', async () => {
    const W = await world('OUT-EMPTY', ...THREE);

    expect(await imports.confirm(W.householdId, W.batch.batchId, [])).toMatchObject({ imported: 0, skipped: 0 });

    expect(await W.stored()).toMatchObject({ status: 'PREVIEWED', confirmedAt: null });
    expect(await W.audited('import.confirmed')).toBe(0);
    expect(await imports.confirm(W.householdId, W.batch.batchId, W.selections)).toMatchObject({ imported: 3 });
  });

  it('audits no override for a declared line that books nothing', async () => {
    const W = await world('OUT-OVERRIDE', ...THREE);
    await imports.confirm(W.householdId, W.batch.batchId, W.selections.slice(0, 1));
    await prisma.importBatch.update({ where: { id: W.batch.batchId }, data: { status: 'PREVIEWED' } });

    await imports.confirm(W.householdId, W.batch.batchId, [{ ...W.selections[0]!, separateMovement: true } as never]);

    expect(await W.audited('import.duplicate_overridden')).toBe(0);
  });
});

describe('a confirmation cut in the middle (IMP-014)', () => {
  it('has counted and audited every movement it left, and a retry completes without duplicates', async () => {
    const W = await world('OUT-CUT', ...THREE);
    const real = ledger.createTransaction.bind(ledger);
    let calls = 0;
    const spy = vi.spyOn(ledger, 'createTransaction').mockImplementation((input, tx) => {
      if (++calls === 3) return Promise.reject(new Error('injected failure'));
      return real(input, tx);
    });
    try {
      await expect(await refusalOf(imports.confirm(W.householdId, W.batch.batchId, W.selections))).toContain('injected failure');
    } finally {
      spy.mockRestore();
    }

    expect(await W.movements()).toBe(2);
    expect(await W.stored()).toMatchObject({ status: 'PREVIEWED', importedRecords: 2 });
    expect(await W.audited('import.line_confirmed')).toBe(2);
    expect(await W.audited('import.confirmed')).toBe(0);

    const retry = await imports.confirm(W.householdId, W.batch.batchId, W.selections);

    expect(retry).toMatchObject({ imported: 1, skipped: 2, errors: [] });
    expect(retry.skippedLines).toHaveLength(2);
    expect(await W.movements()).toBe(3);
    expect(await W.stored()).toMatchObject({ status: 'CONFIRMED', importedRecords: 3 });
  });

  it('counts every line once when two confirmations of one batch run together (TRC-020)', async () => {
    for (let round = 0; round < 5; round++) {
      const W = await world(`OUT-COUNT-${round}`, ...THREE);

      await Promise.all([
        imports.confirm(W.householdId, W.batch.batchId, W.selections),
        imports.confirm(W.householdId, W.batch.batchId, [...W.selections].reverse()),
      ]);

      expect((await W.stored()).importedRecords).toBe(3);
      expect(await W.movements()).toBe(3);
      expect(await W.audited('import.line_confirmed')).toBe(3);
    }
  });
});
