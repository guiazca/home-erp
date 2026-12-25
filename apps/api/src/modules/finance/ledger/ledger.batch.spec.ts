import { describe, expect, it, vi } from 'vitest';
import { LedgerService } from './ledger.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CHECKING = '00000000-0000-4000-8000-0000000000c1';
const CAT = '00000000-0000-4000-8000-0000000000d1';

function makeBatch() {
  const transactionCreateMany = vi.fn(() => Promise.resolve({ count: 1 }));
  const client = {
    financialAccount: {
      count: vi.fn(() => 1),
    },
    $queryRaw: vi.fn(() => Promise.resolve([{ id: CHECKING, status: 'ACTIVE', type: 'CHECKING', name: 'A' }])),
    category: { count: vi.fn(() => 1) },
    transaction: { createMany: transactionCreateMany },
    posting: { createMany: vi.fn(() => Promise.resolve({ count: 2 })) },
    auditEvent: { createMany: vi.fn(() => Promise.resolve({ count: 1 })) },
  };
  const ledger = new LedgerService({} as unknown as PrismaService);
  return { ledger, client, transactionCreateMany };
}

const expense = {
  householdId: H,
  kind: 'EXPENSE' as const,
  description: 'Compra em moeda estrangeira',
  date: new Date('2026-11-01'),
  originalAmount: '12.50',
  originalCurrency: 'usd',
  actorId: '00000000-0000-4000-8000-0000000000a1',
  postings: [
    { accountId: CHECKING, amount: '-10.00', currency: 'EUR' },
    { categoryId: CAT, amount: '10.00', currency: 'EUR' },
  ],
};

describe('LedgerService.createTransactionsBatch (senior review, FIN-27)', () => {
  it('writes the original amount and currency of each transaction, as the single path does', async () => {
    const { ledger, client, transactionCreateMany } = makeBatch();

    await ledger.createTransactionsBatch([expense], client as never);

    expect(transactionCreateMany).toHaveBeenCalledOnce();
    const [{ data }] = transactionCreateMany.mock.calls[0] as unknown as [{ data: Array<Record<string, unknown>> }];
    expect(data[0]).toMatchObject({ originalAmount: '12.50', originalCurrency: 'USD' });
  });
});
