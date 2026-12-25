import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { TransactionsService } from './transactions.service';

// Document approval writes its expense through createExpenseInTx, not createExpense (FIN-30), so the
// input rules must hold there too. Synthetic data only.
const createTransaction = vi.fn(() => Promise.resolve('tx'));
const service = new TransactionsService({} as never, { createTransaction } as never, {} as never, {} as never);
const tx = {} as Prisma.TransactionClient;
const base = { categoryId: 'category', amount: '12.50', currency: 'EUR', date: new Date('2026-12-01'), description: 'Fatura sintética' };

describe('createExpenseInTx checks its own input', () => {
  it.each([
    ['neither account nor card', base, 'TRANSACTION_ACCOUNT_OR_CARD_REQUIRED'],
    ['both account and card', { ...base, accountId: 'account', cardId: 'card' }, 'TRANSACTION_ACCOUNT_AND_CARD_EXCLUSIVE'],
    ['more decimals than the currency has', { ...base, accountId: 'account', currency: 'JPY' }, 'MONEY_NO_DECIMALS_ALLOWED'],
  ])('refuses %s, and writes nothing', async (_name, input, messageCode) => {
    await expect(service.createExpenseInTx(tx, 'household', input)).rejects.toMatchObject({ response: { messageCode } });
    expect(createTransaction).not.toHaveBeenCalled();
  });
});
