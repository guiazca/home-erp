import { describe, expect, it, vi } from 'vitest';
import { ImportsService } from './imports.service';

const HOUSEHOLD = 'h1';
const OTHER_HOUSEHOLD = 'h2';
const ACCOUNT = 'acc1';
const TX = 'tx1';
const REC = 'rec1';

function build(existing: { householdId: string; linked?: boolean }) {
  const amount = { isNegative: () => true, abs: () => ({ toString: () => '5' }), equals: () => true };
  const tx = {
    $executeRaw: vi.fn(() => Promise.resolve(0)),
    $queryRaw: vi.fn(() => Promise.resolve([])),
    transaction: { findFirst: vi.fn(() => Promise.resolve({ importedRecordId: null })), update: vi.fn() },
    importedRecordLink: { create: vi.fn() },
    importedRecord: { updateMany: vi.fn(() => Promise.resolve({ count: 1 })), findMany: vi.fn(() => Promise.resolve([])) },
    reconciliationMatch: { create: vi.fn() },
    importBatch: { update: vi.fn(), updateMany: vi.fn(() => Promise.resolve({ count: 1 })) },
    auditEvent: { create: vi.fn() },
  };
  const prisma = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ status: 'ACTIVE', currency: 'EUR' })) },
    importBatch: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(where.householdId === HOUSEHOLD ? { id: 'b1', accountId: ACCOUNT, status: 'PREVIEWED' } : null),
      ),
      update: vi.fn(),
    },
    importedRecord: {
      count: vi.fn(() => Promise.resolve(0)),
      updateMany: vi.fn(() => Promise.resolve({ count: 1 })),
      findMany: vi.fn(() => Promise.resolve([])),
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: REC,
          isImported: false,
          parsedAmount: amount,
          parsedDate: new Date('2026-11-01'),
          parsedCurrency: 'EUR',
        }),
      ),
    },
    // Mirrors the household / unlinked filters of the real query.
    posting: {
      findFirst: vi.fn(({ where }: { where: { transaction: { householdId: string } } }) =>
        Promise.resolve(
          where.transaction.householdId === existing.householdId && !existing.linked
            ? { id: 'p1', currency: 'EUR', transaction: { date: new Date('2026-11-01') } }
            : null,
        ),
      ),
    },
    auditEvent: { create: vi.fn() },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<void>) => fn(tx)),
  };
  const ledger = { createTransaction: vi.fn() };
  const service = new ImportsService(
    prisma as never,
    ledger as never,
    { put: vi.fn(), delete: vi.fn() } as never,
    {} as never,
    {} as never,
  );
  return { service, prisma, tx, ledger };
}

describe('ImportsService.confirm link action', () => {
  it('links to an existing transaction without creating a new one', async () => {
    const { service, tx, ledger } = build({ householdId: HOUSEHOLD });
    const result = await service.confirm(HOUSEHOLD, 'b1', [{ recordId: REC, linkToTransactionId: TX }]);
    expect(result).toMatchObject({ imported: 1, skipped: 0 });
    expect(ledger.createTransaction).not.toHaveBeenCalled();
    // Under the row lock: an active movement of this household without a line of this account.
    expect(tx.transaction.update).toHaveBeenCalledWith({ where: { id: TX }, data: { importedRecordId: REC } });
    expect(tx.reconciliationMatch.create).toHaveBeenCalledOnce();
  });

  it('skips when the target transaction belongs to another household', async () => {
    const { service, tx } = build({ householdId: OTHER_HOUSEHOLD });
    const result = await service.confirm(HOUSEHOLD, 'b1', [{ recordId: REC, linkToTransactionId: TX }]);
    expect(result).toMatchObject({ imported: 0, skipped: 1 });
    expect(tx.transaction.update).not.toHaveBeenCalled();
  });

  it('skips when the target is already linked to another record', async () => {
    const { service, tx } = build({ householdId: HOUSEHOLD, linked: true });
    const result = await service.confirm(HOUSEHOLD, 'b1', [{ recordId: REC, linkToTransactionId: TX }]);
    expect(result).toMatchObject({ imported: 0, skipped: 1 });
    expect(tx.reconciliationMatch.create).not.toHaveBeenCalled();
  });

  it('skips a selection with neither category nor link', async () => {
    const { service, ledger } = build({ householdId: HOUSEHOLD });
    const result = await service.confirm(HOUSEHOLD, 'b1', [{ recordId: REC }]);
    expect(result).toMatchObject({ imported: 0, skipped: 1 });
    expect(ledger.createTransaction).not.toHaveBeenCalled();
  });

  it('does not find a batch of another household', async () => {
    const { service } = build({ householdId: HOUSEHOLD });
    await expect(service.confirm(OTHER_HOUSEHOLD, 'b1', [{ recordId: REC, linkToTransactionId: TX }])).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_NOT_FOUND' },
    });
  });
});
