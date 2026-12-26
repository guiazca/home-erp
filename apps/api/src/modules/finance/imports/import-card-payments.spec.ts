import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { cardPaymentsFrom, importCardPayment, type CardPaymentPorts } from './import-card-payments';
import type { FileRule } from './import-ledger-guards';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/*
 * A card line the person identifies as the payment of a statement. The refusals below
 * happen before any money moves: each one must answer with its own message code and
 * must not open a transaction.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string) => new Prisma.Decimal(v);

const record = (over: Partial<Parameters<typeof importCardPayment>[5]> = {}) => ({
  id: 'rec-1',
  parsedAmount: dec('-50'),
  parsedDate: D('2026-03-05'),
  parsedCurrency: 'EUR' as string | null,
  externalId: null,
  parsedDescription: 'PAGAMENTO CARTAO',
  ...over,
});

function ports(opts: { cardAccount?: boolean } = {}) {
  const transaction = vi.fn();
  const prisma = {
    card: {
      findFirst: vi.fn(() => Promise.resolve(opts.cardAccount === false ? null : { id: 'card-1' })),
    },
    $transaction: transaction,
  };
  const p = { prisma, cards: {}, transactions: {} } as unknown as CardPaymentPorts;
  return { p, prisma, transaction };
}

const run = (p: CardPaymentPorts, rec: ReturnType<typeof record>, selection: Parameters<typeof importCardPayment>[6], currency = 'EUR') =>
  importCardPayment(
    p,
    'h1',
    'batch-1',
    'acc-card',
    {} as FileRule,
    rec,
    selection,
    currency,
    D('2026-03-01'),
    () => Promise.resolve(true),
    'u1',
  );

const codeOf = (error: unknown) => (error as BadRequestException).getResponse();

describe('importCardPayment: refusals before any money moves', () => {
  it('needs the bank account the payment leaves from', async () => {
    const { p, transaction } = ports();

    await expect(run(p, record(), { statementId: 'st-1' })).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_CARD_PAYMENT_SOURCE_REQUIRED' },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('needs a statement, unless the person explicitly allows paying in excess', async () => {
    const { p, transaction } = ports();

    await expect(run(p, record(), { paymentFromAccountId: 'acc-bank' })).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_CARD_PAYMENT_SOURCE_REQUIRED' },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('accepts no statement when the person allows an excess, and goes on to look for the card', async () => {
    const { p, prisma } = ports({ cardAccount: false });

    // Passing the source check, the next refusal is the missing card: the excess path is not refused here.
    await expect(run(p, record(), { paymentFromAccountId: 'acc-bank', allowExcess: true })).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_CARD_ACCOUNT_WITHOUT_STATEMENTS' },
    });
    expect(prisma.card.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: 'h1', accountId: 'acc-card' } }));
  });

  it('refuses a line in another currency than the account', async () => {
    const { p, transaction } = ports();

    await expect(
      run(p, record({ parsedCurrency: 'BRL' }), { paymentFromAccountId: 'acc-bank', statementId: 'st-1' }),
    ).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_CARD_LINE_CURRENCY_MISMATCH' },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('compares the currency without regard to case', async () => {
    const { p } = ports({ cardAccount: false });

    // The same currency in lower case is not a mismatch: the refusal reached is the next one.
    await expect(
      run(p, record({ parsedCurrency: 'eur' }), { paymentFromAccountId: 'acc-bank', statementId: 'st-1' }),
    ).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_CARD_ACCOUNT_WITHOUT_STATEMENTS' },
    });
  });

  it('refuses an account that is not a card: it has no statements to pay', async () => {
    const { p, transaction } = ports({ cardAccount: false });

    const error = await run(p, record(), { paymentFromAccountId: 'acc-bank', statementId: 'st-1' }).catch((e: unknown) => e);

    expect(codeOf(error)).toEqual({ messageCode: 'IMPORT_CARD_ACCOUNT_WITHOUT_STATEMENTS' });
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('cardPaymentsFrom: card payments that a bank line may stand for', () => {
  it('reads only payments of this household, not cancelled, of the same amount', async () => {
    const findMany = vi.fn((_a: { where: object }) => Promise.resolve([{ transactionId: 'tx-1', transaction: { date: D('2026-03-04') } }]));
    const client = { posting: { findMany } } as unknown as Prisma.TransactionClient;

    const found = await cardPaymentsFrom(client, 'h1', 'acc-bank', dec('-50'), D('2026-03-05'));

    expect(found).toEqual([{ transactionId: 'tx-1', date: D('2026-03-04') }]);
    const query = findMany.mock.calls[0]![0] as { where: { accountId: string; amount: Prisma.Decimal; transaction: object } };
    expect(query.where.accountId).toBe('acc-bank');
    expect(query.where.amount.toString()).toBe('-50');
    expect(query.where.transaction).toMatchObject({ householdId: 'h1', kind: 'CARD_PAYMENT', status: COUNTED_STATUS });
  });
});
