import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';
import { textOrCode } from '../../../shared/error-catalog';

/**
 * Regressões da auditoria de 2026-11-21: o servidor aceitava despesas numa
 * moeda diferente da conta, categorias de tipo errado e pagamentos de fatura
 * acima da dívida. Um lançamento em moeda diferente da conta desaparecia do
 * saldo; as validações têm de recusar antes de gravar.
 */
function build(
  opts: {
    accountCurrency?: string;
    categoryType?: string;
    cardCurrency?: string;
    outstanding?: [string, string];
    noStatements?: boolean;
  } = {},
) {
  const createTransaction = vi.fn((_input?: unknown) => Promise.resolve('t1'));
  const tx = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ currency: opts.accountCurrency ?? 'EUR' })) },
    category: { findFirst: vi.fn(() => Promise.resolve({ type: opts.categoryType ?? 'EXPENSE' })) },
    card: { findFirst: vi.fn(() => Promise.resolve({ accountId: 'cacc', currency: opts.cardCurrency ?? 'EUR', name: 'Visa' })) },
    // Bank expenses that may hold a card payment's debit: none in these cases.
    $queryRaw: vi.fn(() => Promise.resolve([])),
    posting: { findMany: vi.fn(() => Promise.resolve([])) },
    cardStatement: {
      // The card's statements, oldest first. «old» and «st1» owe the same.
      findMany: vi.fn(() => {
        const statement = (id: string, total: string, paid: string, closing: string) => ({
          id,
          closingDate: new Date(closing),
          totalAmount: new Prisma.Decimal(total),
          paidAmount: new Prisma.Decimal(paid),
          creditApplied: new Prisma.Decimal(0),
        });
        const owed = opts.outstanding ?? ['100', '0'];
        return Promise.resolve(
          opts.noStatements
            ? []
            : [
                statement('paid', '50', '50', '2026-08-20'),
                statement('old', owed[0], owed[1], '2026-09-20'),
                statement('st1', owed[0], owed[1], '2026-10-20'),
              ],
        );
      }),
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    card: { findFirst: vi.fn(() => Promise.resolve(null)) },
  };
  const cards = {
    resolveStatement: vi.fn(() => Promise.resolve('st1')),
    statementForAccount: vi.fn(() => Promise.resolve(undefined)),
    recalculateStatement: vi.fn(),
    lockCard: vi.fn(),
  };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    { createTransaction } as unknown as LedgerService,
    cards as unknown as CardsService,
    {} as RefundsService,
  );
  return { service, createTransaction, cards };
}

const expense = { accountId: 'a', categoryId: 'c', amount: '10.00', currency: 'EUR', date: new Date('2026-10-01'), description: 'x' };

describe('transaction validation (audit 2026-11-21)', () => {
  it('rejects an expense in a currency different from the account', async () => {
    const { service, createTransaction } = build({ accountCurrency: 'BRL' });
    await expect(service.createExpense('h', expense)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_MOVEMENT_CURRENCY_NOT_ACCOUNT_CURRENCY' },
    });
    expect(createTransaction).not.toHaveBeenCalled();
  });

  it('rejects an expense with an income category and an income with an expense category', async () => {
    await expect(build({ categoryType: 'INCOME' }).service.createExpense('h', expense)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_CATEGORY_EXPENSE_TYPE_MISMATCH' },
    });
    await expect(
      build({ categoryType: 'EXPENSE' }).service.createIncome('h', {
        accountId: 'a',
        categoryId: 'c',
        amount: '1.00',
        currency: 'EUR',
        date: new Date(),
        description: 'x',
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_CATEGORY_INCOME_TYPE_MISMATCH' } });
  });

  it('accepts a valid expense', async () => {
    const { service, createTransaction } = build();
    await service.createExpense('h', expense);
    expect(createTransaction).toHaveBeenCalledOnce();
  });

  it('rejects a card purchase in another currency', async () => {
    const { service } = build({ cardCurrency: 'BRL' });
    await expect(service.createExpense('h', { ...expense, accountId: undefined, cardId: 'card' })).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_PURCHASE_CURRENCY_NOT_CARD_CURRENCY' },
    });
  });

  it('rejects a card payment above the statement balance and from an account in another currency', async () => {
    const pay = { cardId: 'card', fromAccountId: 'a', amount: '70.00', date: new Date('2026-10-20'), statementId: 'st1' };
    await expect(build({ outstanding: ['100', '40'] }).service.payCardStatement('h', pay)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_PAYMENT_EXCEEDS_OUTSTANDING' },
    });
    await expect(build({ accountCurrency: 'BRL' }).service.payCardStatement('h', { ...pay, amount: '10.00' })).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_MOVEMENT_CURRENCY_NOT_ACCOUNT_CURRENCY' },
    });
    const ok = build({ outstanding: ['100', '40'] });
    await ok.service.payCardStatement('h', { ...pay, amount: '60.00' });
    expect(ok.createTransaction).toHaveBeenCalledOnce();
  });

  it('caps a card payment without statementId at the oldest outstanding statement', async () => {
    const pay = { cardId: 'card', fromAccountId: 'a', amount: '70.00', date: new Date('2026-10-20') };
    await expect(build({ outstanding: ['100', '40'] }).service.payCardStatement('h', pay)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_PAYMENT_EXCEEDS_OUTSTANDING' },
    });
    const ok = build({ outstanding: ['100', '40'] });
    await ok.service.payCardStatement('h', { ...pay, amount: '60.00' });
    expect(ok.createTransaction).toHaveBeenCalledOnce();
    // Vai para a fatura mais antiga em dívida, não para a do ciclo da data.
    expect(ok.createTransaction.mock.calls[0]![0]).toMatchObject({ cardStatementId: 'old' });
    expect(ok.cards.resolveStatement).not.toHaveBeenCalled();
  });

  it('rejects a card payment when there is nothing owed', async () => {
    const pay = { cardId: 'card', fromAccountId: 'a', amount: '1.00', date: new Date('2026-10-20') };
    await expect(build({ noStatements: true }).service.payCardStatement('h', pay)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_PAYMENT_NOTHING_OUTSTANDING' },
    });
  });
});

/**
 * ADR-0036: the reason written on a bank expense cancelled by a card payment moved from
 * transactions.service.ts to packages/i18n. It is stored in the history when it is written,
 * so the key only changes new records. The expectation is the original text, written by hand.
 */
describe('card payment cancellation reason keeps its pt-PT wording', () => {
  it('names the card in the reason stored with the cancelled bank expense', () => {
    const card = 'Cartão Exemplo';
    expect(textOrCode('TRANSACTION_CANCEL_CARD_PAYMENT_REASON', { card })).toBe('Associada ao pagamento da fatura de ' + card);
  });
});
