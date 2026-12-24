import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * Regression: two cross-currency transfers of the same pair on the same day
 * (different effective rates, or two households) hit the global
 * exchange_rates unique key and returned HTTP 409.
 */
describe('TransactionsService.createTransfer effective exchange rate', () => {
  it('upserts the effective rate keyed by pair, date, source and rate', async () => {
    const upsert = vi.fn(() => Promise.resolve({ id: 'rate-1' }));
    const create = vi.fn();
    const tx = {
      exchangeRate: { upsert, create },
      financialAccount: {
        count: vi.fn(() => Promise.resolve(0)),
        findFirst: vi.fn(({ where }: { where: { id: string } }) => Promise.resolve({ currency: where.id === 'a' ? 'BRL' : 'EUR' })),
      },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    const createTransaction = vi.fn(() => Promise.resolve('tr-1'));
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      { createTransaction } as unknown as LedgerService,
      { cardOfAccount: () => Promise.resolve(null) } as unknown as CardsService,
      {} as RefundsService,
    );

    await service.createTransfer('h1', {
      fromAccountId: 'a',
      toAccountId: 'b',
      amount: '600.00',
      currency: 'brl',
      receivedAmount: '100.00',
      receivedCurrency: 'eur',
      exchangeRate: '0.166667',
      date: new Date('2026-10-11'),
      description: 'Câmbio sintético',
    });

    expect(create).not.toHaveBeenCalled();
    const arg = (upsert.mock.calls[0] as unknown as [{ where: Record<string, Record<string, unknown>>; update: unknown }])[0];
    const key = arg.where.fromCurrency_toCurrency_rateDate_source_rate!;
    expect(key.fromCurrency).toBe('BRL');
    expect(key.toCurrency).toBe('EUR');
    expect(String(key.rate)).toBe('0.166667');
    expect(arg.update).toEqual({});
  });
});
