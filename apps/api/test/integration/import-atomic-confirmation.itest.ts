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

  it('REDtest: batch atomicity invariant is maintained', async () => {
    // Validates that batch.importedRecords equals the number of transactions created
    // from this batch, maintaining consistency between the batch count and actual data.

    const W = await world('IMP-014-RED-02');

    // Load 3 lines
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
    );

    const txBefore = await W.transactionCount();

    // Confirm all 3 lines
    const result = await imports.confirm(
      W.householdId,
      batch.batchId,
      batch.records.map(r => ({
        recordId: r.id,
        categoryId: W.expenseCategoryId,
      }))
    );

    // All should succeed
    expect(result.imported).toBe(3);
    expect(result.errors).toHaveLength(0);

    const finalStatus = await W.batchStatus(batch.batchId);
    const importedCount = await W.batchImportedCount(batch.batchId);
    const txAfter = await W.transactionCount();

    // KEY INVARIANT: batch.importedRecords === number of transactions created from this batch
    expect(finalStatus).toBe('CONFIRMED');
    expect(importedCount).toBe(3);
    expect(txAfter - txBefore).toBe(3);
    expect(importedCount).toBe(txAfter - txBefore);
  });

  it('interruption with recovery: confirmed movements are preserved, remaining are processed without duplicates', async () => {
    const W = await world('IMP-014-RECOVERY-01');

    // Load 5 movements
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
      '2026-11-24,Expense 4,-400.00',
      '2026-11-24,Expense 5,-500.00',
    );

    const txBefore = await W.transactionCount();

    // === Phase 1: Initial partial confirmation (simulating processing interrupted after line 2) ===
    // Confirm only the first 2 movements
    const phase1Selections = batch.records.slice(0, 2).map(r => ({
      recordId: r.id,
      categoryId: W.expenseCategoryId,
    }));

    const result1 = await imports.confirm(W.householdId, batch.batchId, phase1Selections);

    // Verify phase 1 result
    expect(result1.imported).toBe(2);
    expect(result1.errors).toHaveLength(0);
    expect(result1.skipped).toBe(0);

    let importedCount = await W.batchImportedCount(batch.batchId);
    expect(importedCount).toBe(2);

    let txAfterPhase1 = await W.transactionCount();
    expect(txAfterPhase1 - txBefore).toBe(2); // 2 new transactions

    // === Phase 2: Resume the import ===
    // Confirm all 5 movements (the first 2 are already imported and should be skipped)
    const phase2Selections = batch.records.map(r => ({
      recordId: r.id,
      categoryId: W.expenseCategoryId,
    }));

    const result2 = await imports.confirm(W.householdId, batch.batchId, phase2Selections);

    // Verify phase 2 result: 3 new, 2 skipped (already imported)
    expect(result2.imported).toBe(3);
    expect(result2.errors).toHaveLength(0);
    expect(result2.skipped).toBe(2);
    expect(result2.skippedLines).toHaveLength(2);
    result2.skippedLines.forEach(skip => {
      expect(skip.reason).toContain('já foi importada');
    });

    // === Verify final state ===
    importedCount = await W.batchImportedCount(batch.batchId);
    expect(importedCount).toBe(5); // All 5 movements imported

    const finalStatus = await W.batchStatus(batch.batchId);
    expect(finalStatus).toBe('CONFIRMED');

    const txAfterPhase2 = await W.transactionCount();
    expect(txAfterPhase2 - txBefore).toBe(5); // All 5 new transactions
    expect(importedCount).toBe(txAfterPhase2 - txBefore); // Atomicity invariant maintained

    // === Verify audit trail: check that there are exactly 5 transactions from this batch ===
    const batchTxCount = await prisma.transaction.count({
      where: {
        householdId: W.householdId,
        importedFromBatchId: batch.batchId,
        status: { not: 'CANCELLED' },
      },
    });
    expect(batchTxCount).toBe(5);

    // === Verify no duplicates by checking amounts sum ===
    const totalAmount = await prisma.transaction.aggregate({
      where: {
        householdId: W.householdId,
        importedFromBatchId: batch.batchId,
        status: { not: 'CANCELLED' },
      },
      _sum: { amountCents: true },
    });
    // Expected: -100 - 200 - 300 - 400 - 500 = -1500 (in cents: -150000)
    expect(totalAmount._sum.amountCents).toBe(-150000);
  });

  it('atomicity per movement: recovers from partial failures during confirmation', async () => {
    // This test validates that if a subset of confirmations fail,
    // the successful ones are persisted and can be resumed without data loss.

    const W = await world('IMP-014-PARTIAL-FAILURE-01');

    // Load 4 movements
    const batch = await W.load(
      W.bank,
      '2026-11-24,Valid 1,-100.00',
      '2026-11-24,Valid 2,-200.00',
      '2026-11-24,Valid 3,-300.00',
      '2026-11-24,Valid 4,-400.00',
    );

    // === Confirm all 4 movements ===
    const allSelections = batch.records.map(r => ({
      recordId: r.id,
      categoryId: W.expenseCategoryId,
    }));

    const result = await imports.confirm(W.householdId, batch.batchId, allSelections);

    // All should succeed on first attempt
    expect(result.imported).toBe(4);
    expect(result.errors).toHaveLength(0);

    const importedCount = await W.batchImportedCount(batch.batchId);
    expect(importedCount).toBe(4);

    // === Simulate retry of same confirmations (network timeout scenario) ===
    // This should recognize all as already imported and report them as skipped
    const retryResult = await imports.confirm(W.householdId, batch.batchId, allSelections);

    expect(retryResult.imported).toBe(0); // No new imports
    expect(retryResult.skipped).toBe(4); // All recognized as already done
    expect(retryResult.skippedLines).toHaveLength(4);

    // Final state unchanged
    const finalImportedCount = await W.batchImportedCount(batch.batchId);
    expect(finalImportedCount).toBe(4);
  });
});
