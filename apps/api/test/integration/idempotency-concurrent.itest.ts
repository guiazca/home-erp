/**
 * CON-008: Concurrent requests with same idempotency key should create only one transaction.
 *
 * RED: Browser resends POST after network cut. Requests arrive at API with same key.
 * Expected: First request creates transaction, second returns existing, third (different data) rejected.
 *
 * The database unique constraint on idempotencyKey is the arbiter: the request that loses the
 * race is answered with the transaction the winner wrote (see replayOnKeyRace in
 * transactions.service.ts). These tests run in the integration suite, not skipped.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { connect, makeHousehold, unbalancedMovements } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
// Whatever the race, the books close: every movement to zero in each currency.
afterEach(async () => {
  expect(await unbalancedMovements(prisma)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('idempotency concurrent requests (CON-008)', () => {
  it('RED: concurrent requests with same idempotency key create exactly one transaction', async () => {
    const H = await makeHousehold(prisma, 'CON-008-CONCURRENT');
    const account = (
      await accounts.create(H.householdId, {
        name: 'Conta Teste',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const idempotencyKey = 'test-concurrent-key-123';
    const expenseData = {
      accountId: account,
      categoryId: H.expenseCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'Concurrent test expense',
      idempotencyKey,
    };

    // Simulate three concurrent requests with same idempotency key
    // Using Promise.all to run them in parallel
    const [result1, result2, result3] = await Promise.all([
      transactions.createExpense(H.householdId, expenseData),
      transactions.createExpense(H.householdId, expenseData),
      transactions.createExpense(H.householdId, expenseData),
    ]);

    // All three should return the same transaction ID (idempotency working)
    expect(result1.id).toBe(result2.id);
    expect(result2.id).toBe(result3.id);

    // Verify only one transaction was actually created in the database
    const count = await prisma.transaction.count({
      where: {
        householdId: H.householdId,
        idempotencyKey: `transaction:${H.householdId}:${idempotencyKey}`,
      },
    });
    expect(count).toBe(1);
  });

  it('RED: same idempotency key returns existing transaction on retry', async () => {
    const H = await makeHousehold(prisma, 'CON-008-REPLAY');
    const account = (
      await accounts.create(H.householdId, {
        name: 'Conta Teste',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const idempotencyKey = 'test-replay-key-456';
    const expenseData = {
      accountId: account,
      categoryId: H.expenseCategoryId,
      amount: '50.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'Replay test expense',
      idempotencyKey,
    };

    // First request
    const first = await transactions.createExpense(H.householdId, expenseData);

    // Simulate retry - should return same transaction
    const retry = await transactions.createExpense(H.householdId, expenseData);

    expect(retry.id).toBe(first.id);
  });

  it('RED: same idempotency key with different data throws ConflictException', async () => {
    const H = await makeHousehold(prisma, 'CON-008-CONFLICT');
    const account = (
      await accounts.create(H.householdId, {
        name: 'Conta Teste',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const idempotencyKey = 'test-conflict-key-789';

    // First request
    await transactions.createExpense(H.householdId, {
      accountId: account,
      categoryId: H.expenseCategoryId,
      amount: '75.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'Original expense',
      idempotencyKey,
    });

    // Retry with different amount (but same key) - should throw ConflictException
    await expect(
      transactions.createExpense(H.householdId, {
        accountId: account,
        categoryId: H.expenseCategoryId,
        amount: '25.00', // Different!
        currency: 'EUR',
        date: day('2026-11-30'),
        description: 'Original expense',
        idempotencyKey,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('income idempotency: concurrent requests with same key create one transaction', async () => {
    const H = await makeHousehold(prisma, 'CON-008-INCOME');
    const account = (
      await accounts.create(H.householdId, {
        name: 'Conta Renda',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '0',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const idempotencyKey = 'test-income-key-999';
    const incomeData = {
      accountId: account,
      categoryId: H.incomeCategoryId,
      amount: '5000.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'Salary',
      idempotencyKey,
    };

    // Concurrent income creation
    const [result1, result2] = await Promise.all([
      transactions.createIncome(H.householdId, incomeData),
      transactions.createIncome(H.householdId, incomeData),
    ]);

    // Should return same transaction
    expect(result1.id).toBe(result2.id);

    // Verify only one in database
    const count = await prisma.transaction.count({
      where: {
        householdId: H.householdId,
        idempotencyKey: `transaction:${H.householdId}:${idempotencyKey}`,
      },
    });
    expect(count).toBe(1);
  });

  it('isolation: idempotency keys are unique per household', async () => {
    // Two households with same idempotency key should create separate transactions
    const H1 = await makeHousehold(prisma, 'CON-008-ISO-H1');
    const H2 = await makeHousehold(prisma, 'CON-008-ISO-H2');

    const account1 = (
      await accounts.create(H1.householdId, {
        name: 'Account H1',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const account2 = (
      await accounts.create(H2.householdId, {
        name: 'Account H2',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const sameKey = 'isolation-test-key';

    // Create with same key in different households
    const result1 = await transactions.createExpense(H1.householdId, {
      accountId: account1,
      categoryId: H1.expenseCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'H1 expense',
      idempotencyKey: sameKey,
    });

    const result2 = await transactions.createExpense(H2.householdId, {
      accountId: account2,
      categoryId: H2.expenseCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: day('2026-11-30'),
      description: 'H2 expense',
      idempotencyKey: sameKey,
    });

    // Should create two different transactions (namespaced by household)
    expect(result1.id).not.toBe(result2.id);
  });
});
