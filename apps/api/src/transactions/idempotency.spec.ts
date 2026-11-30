import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * CON-008: Idempotency keys prevent duplicates when requests are retried.
 * - Same key returns existing transaction (replay)
 * - Different data with same key throws ConflictException (409)
 * - Request without key creates new transaction (no idempotency)
 */

function buildService(txData: { id: string; kind: 'EXPENSE' | 'INCOME' | 'TRANSFER'; status: string; date: Date; postings: Array<{ accountId?: string; amount: Prisma.Decimal; categoryId?: string }> } | null) {
  const ledgerCreateTransaction = vi.fn((input: unknown) => Promise.resolve('new-tx-id'));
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
  };
  const cards = {
    resolveStatement: vi.fn(),
    statementForAccount: vi.fn(() => Promise.resolve(undefined)),
    recalculateStatement: vi.fn(),
  };
  const service = new TransactionsService(prisma as unknown as PrismaService, { createTransaction: ledgerCreateTransaction } as unknown as LedgerService, cards as unknown as CardsService, {} as RefundsService);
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
      status: 'ACTIVE',
      date: new Date('2026-11-30'),
      postings: [
        { accountId: 'account-id', amount: new Prisma.Decimal('-100.00'), categoryId: null },
        { accountId: null, amount: new Prisma.Decimal('100.00'), categoryId: 'category-id' },
      ],
    };
    const { service, ledgerCreateTransaction } = buildService(existingTx);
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
  });

  it('throws ConflictException when the same key is used with different data', async () => {
    const existingTx = {
      id: 'existing-tx-id',
      kind: 'EXPENSE' as const,
      status: 'ACTIVE',
      date: new Date('2026-11-30'),
      postings: [
        { accountId: 'account-id', amount: new Prisma.Decimal('-100.00'), categoryId: null },
        { accountId: null, amount: new Prisma.Decimal('100.00'), categoryId: 'category-id' },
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
    const ledgerCreateTransaction = vi.fn((input: unknown) => Promise.resolve('new-tx-id'));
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
    const service = new TransactionsService(prisma as unknown as PrismaService, { createTransaction: ledgerCreateTransaction } as unknown as LedgerService, cards as unknown as CardsService, {} as RefundsService);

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
  });

});
