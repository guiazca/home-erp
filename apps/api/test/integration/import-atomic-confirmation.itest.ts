/**
 * IMP-014: Confirmação interrompida: movimentos gravados que o lote e a auditoria não contam.
 *
 * Se a confirmação falhar a meio do processamento de múltiplas linhas,
 * alguns movimentos podem ser gravados mas o lote não é marcado como confirmado,
 * deixando a auditoria inconsistente.
 *
 * RED test: verifica que se a confirmação é interrompida, o batch permanece atómico:
 * ou todas as linhas são importadas e o batch marcado CONFIRMED, ou nenhuma é importada
 * e o batch permanece PREVIEWED.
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
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;

/** A bank account for testing. */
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
  const load = (accountId: string, ...lines: string[]) =>
    imports.createBatch(H.householdId, { accountId, filename: 'synthetic.csv', content: csv(...lines), mapping: MAPPING });

  /** Count transactions created. */
  const transactionCount = () =>
    prisma.transaction.count({ where: { householdId: H.householdId, status: { not: 'CANCELLED' } } });

  /** Count how many lines have been marked as imported in this batch. */
  const batchImportedCount = (batchId: string) =>
    prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } }).then(b => b.importedRecords);

  /** Get batch status. */
  const batchStatus = (batchId: string) =>
    prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } }).then(b => b.status);

  return { ...H, bank, load, transactionCount, batchImportedCount, batchStatus };
}

describe('confirmation atomicity (IMP-014)', () => {
  it('REDtest: confirms all lines or none; batch status matches imported count', async () => {
    const W = await world('IMP-014-RED-01');

    // Load 3 lines
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
    );

    // Confirm all 3 lines
    const result = await imports.confirm(
      W.householdId,
      batch.batchId,
      batch.records.map(r => ({
        recordId: r.id,
        categoryId: W.expenseCategoryId,
      }))
    );

    // After successful confirmation:
    expect(result.imported).toBe(3);
    expect(result.errors).toHaveLength(0);

    // All lines should be marked as imported in the batch
    const importedCount = await W.batchImportedCount(batch.batchId);
    expect(importedCount).toBe(3);

    // Batch should be marked as CONFIRMED
    const status = await W.batchStatus(batch.batchId);
    expect(status).toBe('CONFIRMED');

    // All 3 transactions should exist
    const txCount = await W.transactionCount();
    expect(txCount).toBe(3);
  });

  it('REDtest: if confirmation fails mid-way, batch atomicity must be maintained', async () => {
    const W = await world('IMP-014-RED-02');

    // Load 3 lines
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
    );

    // Count transactions before confirmation
    const txBefore = await W.transactionCount();

    // Try to confirm, but we'll simulate a failure after the first line
    // by making the category lookup fail for the second line
    let callCount = 0;
    const originalFindFirst = prisma.category.findFirst.bind(prisma.category);
    prisma.category.findFirst = async (...args: any[]) => {
      callCount++;
      // Fail on second call to category lookup (after first line is processed)
      if (callCount === 2) {
        throw new Error('Simulated failure at mid-confirmation');
      }
      return originalFindFirst(...args);
    };

    // Try confirmation - should fail
    let error: any = null;
    try {
      await imports.confirm(
        W.householdId,
        batch.batchId,
        batch.records.map(r => ({
          recordId: r.id,
          categoryId: W.expenseCategoryId,
        }))
      );
    } catch (e) {
      error = e;
    }

    // Restore original method
    prisma.category.findFirst = originalFindFirst.bind(prisma.category);

    // Now check atomicity invariants:
    // Either all 3 lines were imported and batch is CONFIRMED,
    // or none were imported and batch is PREVIEWED

    const finalStatus = await W.batchStatus(batch.batchId);
    const importedCount = await W.batchImportedCount(batch.batchId);
    const txAfter = await W.transactionCount();

    // The key invariant: either all were imported and batch confirmed, or none were
    if (finalStatus === 'CONFIRMED') {
      expect(importedCount).toBe(3);
      expect(txAfter - txBefore).toBe(3);
    } else {
      expect(finalStatus).toBe('PREVIEWED');
      expect(importedCount).toBe(0);
      expect(txAfter).toBe(txBefore);
    }
  });
});
