import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransferPairingService } from './transfer-pairing.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { CardsService } from '../cards/cards.service';
import type { TransactionsService } from '../transactions/transactions.service';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { RateRow } from '../exchange-rates/rate-policy';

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

function build(rows: ReturnType<typeof tx>[], householdOfRows = 'h1', rates: RateRow[] = []) {
  const dbTx = {
    auditEvent: { create: vi.fn() },
    $queryRaw: vi.fn(() => Promise.resolve([])),
    // The movements as read again under the row lock.
    transaction: {
      findMany: vi.fn(({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(rows.filter((r) => where.id.in.includes(r.id)).map((r) => ({ reversals: [], ...r }))),
      ),
    },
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
  const exchangeRates = { forPeriod: vi.fn(() => Promise.resolve(rates)) };
  const service = new TransferPairingService(
    prisma as unknown as PrismaService,
    transactions as unknown as TransactionsService,
    exchangeRates as unknown as ExchangeRatesService,
    {} as CardsService,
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

  // FIN-116: a fee with more decimals than its currency is refused, as D8 refuses it elsewhere.
  it('refuses a fee with more decimals than its currency and changes nothing (FIN-116)', async () => {
    // The debit is capital plus fee (200.000 + 0.005), so without the check the pair would go through.
    const { service, transactions } = build([tx('d', 'A', '-200.005'), tx('c', 'B', '200.00')]);
    await expect(service.pair('h1', 'd', 'c', 'u1', undefined, undefined, { amount: '0.005', categoryId: 'cat' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(transactions.createTransferInTx).not.toHaveBeenCalled();
    expect(transactions.cancelInTx).not.toHaveBeenCalled();
  });

  it('refuses a pair that breaks the rules and changes nothing', async () => {
    const { service, transactions } = build([tx('d', 'A', '-200.00'), tx('c', 'B', '199.00')]);
    await expect(service.pair('h1', 'd', 'c')).rejects.toBeInstanceOf(BadRequestException);
    expect(transactions.createTransferInTx).not.toHaveBeenCalled();
    expect(transactions.cancelInTx).not.toHaveBeenCalled();
  });

  it('refuses to pair a movement already linked to a planned charge, so unpairing cannot leave the charge open (senior review, 01b FIN-32)', async () => {
    const linked = { ...tx('d', 'A', '-200.00'), expectedChargeId: 'charge-1' };
    const { service, transactions } = build([linked, tx('c', 'B', '200.00')]);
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

describe('TransferPairingService.pair: cross-currency rate (issue #112, item 3)', () => {
  // 200 EUR out, 1000 BRL in: an implied rate of 5.
  const crossRows = () => [tx('d', 'A', '-200.00', '2026-10-10', 'EUR'), tx('c', 'B', '1000.00', '2026-10-10', 'BRL')];
  const rate = (value: string): RateRow => ({
    id: `r-${value}`,
    fromCurrency: 'EUR',
    toCurrency: 'BRL',
    rate: value,
    referenceDate: new Date('2026-10-01T00:00:00Z'),
    source: 'MANUAL',
    createdAt: new Date('2026-10-01T00:00:00Z'),
  });

  it('refuses a pair whose implied rate is more than the tolerance away from the reporting rate, writing nothing', async () => {
    const { service, transactions, dbTx } = build(crossRows(), 'h1', [rate('6.00')]);
    await expect(service.pair('h1', 'd', 'c', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    expect(transactions.createTransferInTx).not.toHaveBeenCalled();
    expect(transactions.cancelInTx).not.toHaveBeenCalled();
    expect(dbTx.transferPair.create).not.toHaveBeenCalled();
  });

  it('accepts a pair within the tolerance of the reporting rate', async () => {
    const { service, transactions } = build(crossRows(), 'h1', [rate('5.20')]);
    await expect(service.pair('h1', 'd', 'c', 'u1')).resolves.toEqual({ transferId: 'transfer-1' });
    expect(transactions.createTransferInTx).toHaveBeenCalledOnce();
  });

  it('keeps accepting a confirmed cross-currency pair when no reporting rate is registered', async () => {
    const { service, transactions } = build(crossRows(), 'h1', []);
    await expect(service.pair('h1', 'd', 'c', 'u1')).resolves.toEqual({ transferId: 'transfer-1' });
    expect(transactions.createTransferInTx).toHaveBeenCalledOnce();
  });
});
