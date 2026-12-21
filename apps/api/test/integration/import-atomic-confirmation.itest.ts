/**
 * IMP-014: Confirmação interrompida: movimentos gravados que o lote e a auditoria não contam.
 *
 * RED test: verifica que por-movement atomicity é mantida. Cada movimento é confirmado
 * isoladamente; se um falha, os anteriores persistem; retentativas são idempotentes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { refusalText } from './refusal-text';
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

  it('idempotent confirmation: re-confirming an already-confirmed batch throws BadRequestException', async () => {
    const W = await world('IMP-014-IDEMPOTENT-01');

    // Load 3 lines
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
    );

    const txBefore = await W.transactionCount();
    const allSelections = batch.records.map(r => ({
      recordId: r.id,
      categoryId: W.expenseCategoryId,
    }));

    // === First confirmation: should succeed ===
    const result1 = await imports.confirm(W.householdId, batch.batchId, allSelections);
    expect(result1.imported).toBe(3);
    expect(result1.errors).toHaveLength(0);

    let importedCount = await W.batchImportedCount(batch.batchId);
    expect(importedCount).toBe(3);

    let status = await W.batchStatus(batch.batchId);
    expect(status).toBe('CONFIRMED');

    const txAfterFirst = await W.transactionCount();
    expect(txAfterFirst - txBefore).toBe(3); // 3 new transactions

    // === Second attempt on same batch: should throw ===
    let error: any = null;
    try {
      await imports.confirm(W.householdId, batch.batchId, allSelections);
    } catch (err) {
      error = err;
    }

    // Per service: "Esta importação já foi confirmada."
    expect(error).toBeDefined();
    expect(refusalText(error)).toContain('Esta importação já foi confirmada');

    // === Verify no duplicates ===
    const finalTxCount = await W.transactionCount();
    expect(finalTxCount - txBefore).toBe(3); // Still exactly 3, no duplicates

    const batchTxCount = await prisma.transaction.count({
      where: {
        householdId: W.householdId,
        importedRecord: { batchId: batch.batchId },
        status: { not: 'CANCELLED' },
      },
    });
    expect(batchTxCount).toBe(3); // Exactly 3 transactions from this batch
  });

  it('RED test: interrupted confirmation with deterministic failure injection', async () => {
    // Validates that when ledger.createTransaction fails mid-confirmation,
    // already-booked movements persist, batch state reflects only what was imported,
    // and retentative confirms the remaining movements without duplicates.

    const W = await world('IMP-014-RED-INTERRUPT-01');

    // Load 5 lines
    const batch = await W.load(
      W.bank,
      '2026-11-24,Expense 1,-100.00',
      '2026-11-24,Expense 2,-200.00',
      '2026-11-24,Expense 3,-300.00',
      '2026-11-24,Expense 4,-400.00',
      '2026-11-24,Expense 5,-500.00',
    );

    const txBefore = await W.transactionCount();
    const allSelections = batch.records.map(r => ({
      recordId: r.id,
      categoryId: W.expenseCategoryId,
    }));

    // === First attempt: inject failure after 2 successful calls ===
    let callCount = 0;
    // Create a wrapper around ledger that counts and fails on the 3rd call
    const mockedLedger = {
      ...ledger,
      createTransaction: async (input: any, tx: any) => {
        callCount++;
        if (callCount > 2) {
          throw new Error('Injected failure: simulated network/database error');
        }
        return ledger.createTransaction(input, tx);
      },
    };

    // Create a test-specific ImportsService with the mocked ledger
    const importsWithMockedLedger = new ImportsService(prisma, mockedLedger as any, storage as never, cards, transactions);

    // Attempt to confirm all 5: should fail after 2 succeed
    let error1: any = null;
    const result1 = await importsWithMockedLedger.confirm(W.householdId, batch.batchId, allSelections).catch((err) => {
      error1 = err;
      return null;
    });

    // If error was thrown (not caught), the error should contain the injected message
    expect(error1).toBeDefined();
    expect(error1?.message).toContain('Injected failure');

    // Check partial state after interruption
    const txAfterInterrupt = await W.transactionCount();
    const importedAfterInterrupt = await W.batchImportedCount(batch.batchId);
    const statusAfterInterrupt = await W.batchStatus(batch.batchId);

    // The batch should still be in PREVIEWED (error happened, so not all selected succeeded)
    // But batch.importedRecords should show only the 2 that actually booked
    expect(statusAfterInterrupt).toBe('PREVIEWED');
    expect(importedAfterInterrupt).toBe(2); // Only 2 were actually created before failure
    expect(txAfterInterrupt - txBefore).toBe(2); // 2 transactions exist

    // Verify the 2 that were created have the correct batch link
    const batchTxCountAfterInterrupt = await prisma.transaction.count({
      where: {
        householdId: W.householdId,
        importedRecord: { batchId: batch.batchId },
        status: { not: 'CANCELLED' },
      },
    });
    expect(batchTxCountAfterInterrupt).toBe(2); // Only the 2 that booked belong to this batch

    // === Second attempt: resume the confirmation (retentative) ===
    // Use the real ledger now (no more injection)
    // Send all 5 selections again; first 2 are already imported and will be skipped,
    // remaining 3 will be processed
    const result2 = await imports.confirm(W.householdId, batch.batchId, allSelections);

    // The first 2 are already imported, so they appear in skippedLines
    expect(result2.imported).toBe(3); // The 3 that were not yet imported
    expect(result2.skippedLines).toHaveLength(2); // The 2 already imported
    expect(result2.errors).toHaveLength(0);

    // Final state: all 5 imported
    const importedFinal = await W.batchImportedCount(batch.batchId);
    expect(importedFinal).toBe(5);

    const statusFinal = await W.batchStatus(batch.batchId);
    expect(statusFinal).toBe('CONFIRMED');

    const txFinal = await W.transactionCount();
    expect(txFinal - txBefore).toBe(5); // All 5 transactions exist

    // Verify no duplicates: exactly 5 from this batch
    const batchTxCountFinal = await prisma.transaction.count({
      where: {
        householdId: W.householdId,
        importedRecord: { batchId: batch.batchId },
        status: { not: 'CANCELLED' },
      },
    });
    expect(batchTxCountFinal).toBe(5);

    // KEY INVARIANT: batch.importedRecords === number of transactions created from this batch
    expect(importedFinal).toBe(batchTxCountFinal);
  });
});
