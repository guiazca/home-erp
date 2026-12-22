import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransferPairingService } from './transfer-pairing.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { TransactionsService } from '../transactions/transactions.service';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';

const tx = (id: string, account: string, amount: string, date = '2026-10-10', currency = 'EUR') => ({
  id,
  householdId: 'h1',
  kind: amount.startsWith('-') ? 'EXPENSE' : 'INCOME',
  status: 'CLEARED',
  description: `d ${id}`,
  date: new Date(date),
  postings: [
    { accountId: account, categoryId: null, amount: { toString: () => amount }, currency },
    { accountId: null, categoryId: 'cat', amount: { toString: () => (amount.startsWith('-') ? amount.slice(1) : `-${amount}`) }, currency },
  ],
});

function build(rows: ReturnType<typeof tx>[], householdOfRows = 'h1') {
  const dbTx = {
    auditEvent: { create: vi.fn() },
    $queryRaw: vi.fn(() => Promise.resolve([])),
    transaction: { count: vi.fn(() => Promise.resolve(2)) },
    refundLink: { count: vi.fn(() => Promise.resolve(0)) },
    importedRecord: { findMany: vi.fn(() => Promise.resolve([])) },
    transferPair: { create: vi.fn(() => Promise.resolve({ id: 'pair-1' })) },
  };
  const prisma = {
    transaction: {
      findMany: vi.fn(({ where }: { where: { householdId: string; id?: { in: string[] } } }) =>
        Promise.resolve(where.householdId === householdOfRows ? rows.filter((r) => where.id?.in.includes(r.id)) : []),
      ),
    },
    card: { findFirst: vi.fn(() => Promise.resolve({ id: 'card-1' })) },
    financialAccount: { findFirst: vi.fn(({ where }: { where: { id: string } }) => Promise.resolve({ id: where.id, name: where.id })) },
    $transaction: (fn: (t: typeof dbTx) => Promise<unknown>) => fn(dbTx),
  };
  const transactions = {
    createTransferInTx: vi.fn(() => Promise.resolve({ id: 'transfer-1' })),
    cancelInTx: vi.fn(() => Promise.resolve()),
    payCardStatementInTx: vi.fn(() => Promise.resolve({ id: 'payment-1' })),
  };
  const service = new TransferPairingService(
    prisma as unknown as PrismaService,
    transactions as unknown as TransactionsService,
    {} as ExchangeRatesService,
  );
  return { service, transactions, prisma, dbTx };
}

describe('TransferPairingService.pair', () => {
  it('creates one transfer and cancels both originals in the same transaction, never deleting', async () => {
    const { service, transactions, dbTx } = build([tx('d', 'A', '-200.00'), tx('c', 'B', '200.00')]);
    const r = await service.pair('h1', 'd', 'c', 'u1');
    expect(r.transferId).toBe('transfer-1');
    expect(transactions.createTransferInTx).toHaveBeenCalledOnce();
    expect(transactions.cancelInTx).toHaveBeenCalledTimes(2);
    expect(dbTx.auditEvent.create).toHaveBeenCalledOnce();
  });

  it('keeps nominal amounts independent for BRL/EUR and writes no exchange rate', async () => {
    const { service, transactions } = build([
      tx('d', 'BB', '-1000.00', '2026-10-10', 'BRL'),
      tx('c', 'MIL', '158.00', '2026-10-12', 'EUR'),
    ]);
    await service.pair('h1', 'd', 'c');
    const input = (transactions.createTransferInTx.mock.calls[0] as unknown as [unknown, string, Record<string, string>])[2];
    expect(input).toMatchObject({ currency: 'BRL', receivedCurrency: 'EUR', receivedAmount: '158.000000' });
    // Issue #112, item 3: pairing writes no exchange rate; the implied rate is not stored.
    expect(input).not.toHaveProperty('exchangeRate');
  });

  it('refuses a pair that breaks the rules and changes nothing', async () => {
    const { service, transactions } = build([tx('d', 'A', '-200.00'), tx('c', 'B', '199.00')]);
    await expect(service.pair('h1', 'd', 'c')).rejects.toBeInstanceOf(BadRequestException);
    expect(transactions.createTransferInTx).not.toHaveBeenCalled();
    expect(transactions.cancelInTx).not.toHaveBeenCalled();
  });

  it('never pairs transactions from another household', async () => {
    const { service, transactions, prisma } = build([tx('d', 'A', '-200.00'), tx('c', 'B', '200.00')], 'h1');
    await expect(service.pair('h2', 'd', 'c')).rejects.toBeInstanceOf(NotFoundException);
    expect((prisma.transaction.findMany.mock.calls[0] as unknown as [{ where: { householdId: string } }])[0].where.householdId).toBe('h2');
    expect(transactions.createTransferInTx).not.toHaveBeenCalled();
  });

  it('keeps the bank text of a debit paired with a card statement payment (TRC-021)', async () => {
    const { service, transactions, prisma } = build([
      { ...tx('d', 'A', '-200.00'), description: 'COMPRA PAG CARTAO 4471' },
      tx('c', 'C', '200.00'),
    ]);
    prisma.financialAccount.findFirst.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve({ id: where.id, name: where.id, type: where.id === 'C' ? 'CREDIT_CARD' : 'CHECKING' }),
    );
    await service.pair('h1', 'd', 'c', 'u1', 'statement-1');
    expect(transactions.payCardStatementInTx).toHaveBeenCalledOnce();
    const options = (transactions.payCardStatementInTx.mock.calls[0] as unknown as unknown[])[4];
    expect(options).toEqual({ description: 'COMPRA PAG CARTAO 4471' });
  });
});
