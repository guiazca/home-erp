import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * CON-008: Idempotency keys prevent duplicates when requests are retried.
 * - Same key returns existing transaction (replay)
 * - Different data with same key throws ConflictException (409)
 * - Request without key creates new transaction (no idempotency)
 */

function buildService(
  txData: {
    id: string;
    kind: 'EXPENSE' | 'INCOME' | 'TRANSFER';
    status: string;
    date: Date;
    description?: string;
    notes?: string | null;
    postings: Array<{ accountId?: string; amount: Prisma.Decimal; categoryId?: string }>;
  } | null,
) {
  const ledgerCreateTransaction = vi.fn((_input: unknown) => Promise.resolve('new-tx-id'));
  const tx = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ currency: 'EUR' })) },
    category: { findFirst: vi.fn(() => Promise.resolve({ type: 'EXPENSE' })) },
    card: { findFirst: vi.fn(() => Promise.resolve(null)) },
    transaction: {
      findFirst: vi.fn(() => Promise.resolve(txData)),
    },
    cardStatement: {
      findMany: vi.fn(() => Promise.resolve([])),
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    transaction: tx.transaction,
    // A row recorded before request digests existed: only its stored fields compare.
    auditEvent: { findFirst: vi.fn(() => Promise.resolve(null)) },
  };
  const cards = {
    resolveStatement: vi.fn(),
    statementForAccount: vi.fn(() => Promise.resolve(undefined)),
    recalculateStatement: vi.fn(),
  };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    { createTransaction: ledgerCreateTransaction } as unknown as LedgerService,
    cards as unknown as CardsService,
    {} as RefundsService,
  );
  return { service, ledgerCreateTransaction, tx };
}

describe('transaction idempotency (CON-008)', () => {
  it('creates a new expense when no idempotency key is provided', async () => {
    const { service, ledgerCreateTransaction } = buildService(null);
    const result = await service.createExpense('household-id', {
      accountId: 'account-id',
      categoryId: 'category-id',
      amount: '100.00',
      currency: 'EUR',
      date: new Date('2026-11-30'),
      description: 'Test expense',
    });
    expect(result.id).toBe('new-tx-id');
    expect(ledgerCreateTransaction).toHaveBeenCalledOnce();
  });

  it('replays the same transaction when the idempotency key matches', async () => {
    const existingTx = {
      id: 'existing-tx-id',
      kind: 'EXPENSE' as const,
      status: 'CLEARED',
      date: new Date('2026-11-30'),
      description: 'Test expense',
      postings: [
        { accountId: 'account-id', amount: new Prisma.Decimal('-100.00') },
        { amount: new Prisma.Decimal('100.00'), categoryId: 'category-id' },
      ],
    };
    const { service, ledgerCreateTransaction, tx } = buildService(existingTx);
    const result = await service.createExpense('household-id', {
      accountId: 'account-id',
      categoryId: 'category-id',
      amount: '100.00',
      currency: 'EUR',
      date: new Date('2026-11-30'),
      description: 'Test expense',
      idempotencyKey: 'key-123',
    });
    expect(result.id).toBe('existing-tx-id');
    expect(ledgerCreateTransaction).not.toHaveBeenCalled();
    // The lookup is scoped to the household and to the namespaced key, not to the bare key.
    expect(tx.transaction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ householdId: 'household-id', idempotencyKey: 'transaction:household-id:key-123' }),
      }),
    );
  });

  // Regression for senior review 01b FIN-108: the same key with another description is another request.
  it('refuses a repeated key whose description differs, instead of replaying the old movement', async () => {
    const existingTx = {
      id: 'existing-tx-id',
      kind: 'EXPENSE' as const,
      status: 'ACTIVE',
      date: new Date('2026-11-30'),
      description: 'Test expense',
      notes: null,
      postings: [
        { accountId: 'account-id', amount: new Prisma.Decimal('-100.00') },
        { amount: new Prisma.Decimal('100.00'), categoryId: 'category-id' },
      ],
    };
    const { service, ledgerCreateTransaction } = buildService(existingTx);
    await expect(
      service.createExpense('household-id', {
        accountId: 'account-id',
        categoryId: 'category-id',
        amount: '100.00',
        currency: 'EUR',
        date: new Date('2026-11-30'),
        description: 'Netflix',
        idempotencyKey: 'key-123',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ledgerCreateTransaction).not.toHaveBeenCalled();
  });

  it('throws ConflictException when the same key is used with different data', async () => {
    const existingTx = {
      id: 'existing-tx-id',
      kind: 'EXPENSE' as const,
      status: 'CLEARED',
      date: new Date('2026-11-30'),
      description: 'Test expense',
      postings: [
        { accountId: 'account-id', amount: new Prisma.Decimal('-100.00') },
        { amount: new Prisma.Decimal('100.00'), categoryId: 'category-id' },
      ],
    };
    const { service } = buildService(existingTx);
    await expect(
      service.createExpense('household-id', {
        accountId: 'account-id',
        categoryId: 'category-id',
        amount: '50.00', // different amount
        currency: 'EUR',
        date: new Date('2026-11-30'),
        description: 'Test expense',
        idempotencyKey: 'key-123',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates income with idempotency key', async () => {
    const ledgerCreateTransaction = vi.fn((_input: unknown) => Promise.resolve('new-tx-id'));
    const tx = {
      financialAccount: { findFirst: vi.fn(() => Promise.resolve({ currency: 'EUR' })) },
      category: { findFirst: vi.fn(() => Promise.resolve({ type: 'INCOME' })) },
      card: { findFirst: vi.fn(() => Promise.resolve(null)) },
      transaction: {
        findFirst: vi.fn(() => Promise.resolve(null)),
      },
      cardStatement: {
        findMany: vi.fn(() => Promise.resolve([])),
      },
    };
    const prisma = {
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      transaction: tx.transaction,
      card: { findFirst: vi.fn(() => Promise.resolve(null)) },
    };
    const cards = {
      resolveStatement: vi.fn(),
      statementForAccount: vi.fn(() => Promise.resolve(undefined)),
      recalculateStatement: vi.fn(),
    };
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      { createTransaction: ledgerCreateTransaction } as unknown as LedgerService,
      cards as unknown as CardsService,
      {} as RefundsService,
    );

    const result = await service.createIncome('household-id', {
      accountId: 'account-id',
      categoryId: 'category-id',
      amount: '500.00',
      currency: 'EUR',
      date: new Date('2026-11-30'),
      description: 'Test income',
      idempotencyKey: 'income-key-123',
    });
    expect(result.id).toBe('new-tx-id');
    expect(ledgerCreateTransaction).toHaveBeenCalledOnce();
    // The ledger receives the namespaced key, so the stored row can be found again.
    const [ledgerInput] = ledgerCreateTransaction.mock.calls[0] as unknown as [{ idempotencyKey?: string }];
    expect(ledgerInput.idempotencyKey).toBe('transaction:household-id:income-key-123');
  });

  it('replays a transfer with a fee under the same key', async () => {
    // The stored transfer also holds the fee lines, so the replay must count them.
    const existingTransfer = {
      id: 'existing-transfer-id',
      kind: 'TRANSFER' as const,
      status: 'CLEARED',
      date: new Date('2026-11-30'),
      postings: [
        { accountId: 'from-account', amount: new Prisma.Decimal('-100.00') },
        { accountId: 'to-account', amount: new Prisma.Decimal('100.00') },
        { accountId: 'from-account', amount: new Prisma.Decimal('-2.00') },
        { categoryId: 'fee-category', amount: new Prisma.Decimal('2.00') },
      ],
    };
    const { service, ledgerCreateTransaction } = buildService(existingTransfer);
    const result = await service.createTransfer('household-id', {
      fromAccountId: 'from-account',
      toAccountId: 'to-account',
      amount: '100.00',
      currency: 'EUR',
      feeAmount: '2.00',
      feeCategoryId: 'fee-category',
      date: new Date('2026-11-30'),
      description: 'Test transfer with fee',
      idempotencyKey: 'transfer-fee-key-123',
    });
    expect(result.id).toBe('existing-transfer-id');
    expect(ledgerCreateTransaction).not.toHaveBeenCalled();
  });

  it('replays a cross-currency transfer under the same key', async () => {
    // Each currency closes against its counterpart leg: four account lines are stored.
    const existingTransfer = {
      id: 'existing-fx-transfer-id',
      kind: 'TRANSFER' as const,
      status: 'CLEARED',
      date: new Date('2026-11-30'),
      postings: [
        { accountId: 'from-account', amount: new Prisma.Decimal('-100.00') },
        { accountId: 'to-account', amount: new Prisma.Decimal('110.00') },
        { accountId: 'to-account', amount: new Prisma.Decimal('100.00') },
        { accountId: 'from-account', amount: new Prisma.Decimal('-110.00') },
      ],
    };
    const { service, ledgerCreateTransaction } = buildService(existingTransfer);
    const result = await service.createTransfer('household-id', {
      fromAccountId: 'from-account',
      toAccountId: 'to-account',
      amount: '100.00',
      currency: 'EUR',
      receivedAmount: '110.00',
      receivedCurrency: 'USD',
      exchangeRate: '1.10',
      date: new Date('2026-11-30'),
      description: 'Test FX transfer',
      idempotencyKey: 'transfer-fx-key-123',
    });
    expect(result.id).toBe('existing-fx-transfer-id');
    expect(ledgerCreateTransaction).not.toHaveBeenCalled();
  });
});
