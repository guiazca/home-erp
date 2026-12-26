import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService, type PostingInput } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { requestDigest } from '../ledger/request-digest';
import { newId } from '../../../shared/id';
import { negate, toDecimal } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { rateMatchesAmounts } from './exchange-rate-check';
import { findIdempotentTransaction } from './idempotent-movement';
import { assertAccountCurrency, assertCategoryType, replayOnKeyRace } from './movement-writes';

/**
 * Transfers between own accounts: neither income nor expense.
 *
 * Both lines touch accounts, none a category, so no spending report sees them.
 * Across currencies each currency closes against its counterpart, and the fee is
 * a real expense of its own.
 */
export class Transfers {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
  ) {}

  /**
   * Uma transferência NÃO é receita nem despesa.
   *
   * Ambas as linhas tocam contas; nenhuma toca categoria. Por isso é invisível
   * em qualquer relatório de gastos, sem exceções no código de relatórios.
   *
   * Em transferências internacionais as moedas diferem: cada moeda fecha contra
   * a sua contrapartida, e a tarifa é uma despesa real e separada.
   */
  async createTransfer(
    householdId: string,
    input: {
      fromAccountId: string;
      toAccountId: string;
      amount: string;
      currency: string;
      /** Preenchido apenas quando as moedas diferem. */
      receivedAmount?: string;
      receivedCurrency?: string;
      exchangeRate?: string;
      feeAmount?: string;
      feeCategoryId?: string;
      date: Date;
      description: string;
      notes?: string;
      idempotencyKey?: string;
    },
    actorId?: string,
  ): Promise<{ id: string }> {
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_TRANSFER_SAME_ACCOUNT' });
    }

    // Compared uppercased: "EUR" and "eur" taken as two currencies moved the amount twice.
    const isCrossCurrency = Boolean(input.receivedCurrency) && input.receivedCurrency!.toUpperCase() !== input.currency.toUpperCase();

    if (isCrossCurrency && !input.receivedAmount) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_TRANSFER_RECEIVED_AMOUNT_REQUIRED' });
    }
    assertCurrencyPrecision(input.amount, input.currency, 'amount');
    if (input.feeAmount) assertCurrencyPrecision(input.feeAmount, input.currency, 'feeAmount');
    if (isCrossCurrency) {
      assertCurrencyPrecision(input.receivedAmount!, input.receivedCurrency!, 'receivedAmount');
    } else if (input.receivedAmount && !toDecimal(input.receivedAmount).equals(toDecimal(input.amount))) {
      // It would be ignored in silence, and only `amount` would move.
      throw new BadRequestException({ messageCode: 'TRANSACTION_TRANSFER_SAME_CURRENCY_RECEIVED_MISMATCH' });
    }
    if (input.exchangeRate) {
      if (!toDecimal(input.exchangeRate).greaterThan(0)) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_EXCHANGE_RATE_NOT_POSITIVE' });
      }
      const received = isCrossCurrency ? input.receivedAmount! : input.amount;
      const receivedCurrency = isCrossCurrency ? input.receivedCurrency! : input.currency;
      if (!rateMatchesAmounts(input.amount, received, input.exchangeRate, receivedCurrency)) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_EXCHANGE_RATE_MISMATCH' });
      }
    }

    // Check for idempotent replay BEFORE the main transaction. The expected lines come
    // from the same builder as the write: a stored transfer with a fee or a second
    // currency holds more account lines than the request states.
    const expectedAccountLines = this.transferPostings(input, isCrossCurrency)
      .filter((p) => p.accountId)
      .map((p) => [p.accountId!, p.amount] as [string, string]);
    const digest = requestDigest('transfer', input);
    const replay = () =>
      findIdempotentTransaction(
        this.prisma,
        householdId,
        input.idempotencyKey,
        'TRANSFER',
        input.date,
        expectedAccountLines,
        undefined,
        null,
        digest,
      );
    if (input.idempotencyKey) {
      const existing = await replay();
      if (existing) return existing;
    }

    return replayOnKeyRace(
      () => this.prisma.$transaction((tx) => this.createTransferInTx(tx, householdId, input, actorId, isCrossCurrency, digest)),
      replay,
    );
  }

  /** Corpo da transferência, reutilizável dentro de outra transação (emparelhamento). */
  async createTransferInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    input: Parameters<Transfers['createTransfer']>[1],
    actorId: string | undefined,
    isCrossCurrency: boolean,
    digest?: string,
  ): Promise<{ id: string }> {
    // Uma tarifa sem categoria era aceite e ignorada em silêncio (o dinheiro
    // da tarifa nunca saía da conta). Recusa-se; e a categoria tem de ser de despesa.
    if (input.feeAmount) {
      if (!input.feeCategoryId) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_FEE_CATEGORY_REQUIRED' });
      }
      await assertCategoryType(tx, householdId, input.feeCategoryId, 'EXPENSE');
    }

    // Nor does money leave a credit card by a generic transfer: the debt would rise
    // outside every statement. Cash advances are a future feature (C11).
    const fromCard =
      (await this.cards.cardOfAccount(tx, householdId, input.fromAccountId)) !== null ||
      (await tx.financialAccount.count({ where: { id: input.fromAccountId, householdId, type: 'CREDIT_CARD' } })) > 0;
    if (fromCard) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_TRANSFER_FROM_CREDIT_CARD' });
    }

    // A transfer lowers a card debt without paying any statement (C9).
    if (await this.cards.cardOfAccount(tx, householdId, input.toAccountId)) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_TRANSFER_TO_CREDIT_CARD' });
    }

    // Cada conta só recebe/envia na sua própria moeda.
    await assertAccountCurrency(tx, householdId, input.fromAccountId, input.currency);
    await assertAccountCurrency(tx, householdId, input.toAccountId, isCrossCurrency ? input.receivedCurrency! : input.currency);
    let exchangeRateId: string | undefined;

    if (isCrossCurrency && input.exchangeRate) {
      // A taxa fica registada com a sua data. Movimentos históricos nunca são
      // recalculados com a cotação de hoje.
      // Upsert: a repeated pair/date/rate reuses the row, a different rate on
      // the same day creates its own (was: unique violation → HTTP 409).
      const fromCurrency = input.currency.toUpperCase();
      const toCurrency = input.receivedCurrency!.toUpperCase();
      const effective = toDecimal(input.exchangeRate);
      const rate = await tx.exchangeRate.upsert({
        where: {
          fromCurrency_toCurrency_rateDate_source_rate: {
            fromCurrency,
            toCurrency,
            rateDate: input.date,
            source: 'MANUAL',
            rate: effective,
          },
        },
        create: {
          id: newId(),
          fromCurrency,
          toCurrency,
          rate: effective,
          rateDate: input.date,
          source: 'MANUAL',
        },
        update: {},
      });
      exchangeRateId = rate.id;
    }

    const postings = this.transferPostings(input, isCrossCurrency, exchangeRateId);

    const namespacedKey = input.idempotencyKey ? `transaction:${householdId}:${input.idempotencyKey}` : undefined;

    const id = await this.ledger.createTransaction(
      {
        householdId,
        kind: 'TRANSFER',
        description: input.description,
        date: input.date,
        notes: input.notes,
        actorId,
        idempotencyKey: namespacedKey,
        requestDigest: digest,
        postings,
      },
      tx,
    );
    return { id };
  }

  /**
   * Linhas de livro de uma transferência. A escrita e o replay da chave de
   * idempotência usam esta função: se divergirem, um pedido repetido dá 409.
   */
  private transferPostings(
    input: Parameters<Transfers['createTransfer']>[1],
    isCrossCurrency: boolean,
    exchangeRateId?: string,
  ): PostingInput[] {
    const postings: PostingInput[] = [
      {
        accountId: input.fromAccountId,
        amount: negate(input.amount).toString(),
        currency: input.currency,
      },
      isCrossCurrency
        ? {
            accountId: input.toAccountId,
            amount: input.receivedAmount!,
            currency: input.receivedCurrency!,
            exchangeRateId,
          }
        : { accountId: input.toAccountId, amount: input.amount, currency: input.currency },
    ];

    // Numa transferência entre moedas diferentes cada moeda tem de fechar.
    // A contrapartida é a linha simétrica na mesma moeda.
    if (isCrossCurrency) {
      postings.push(
        { accountId: input.toAccountId, amount: input.amount, currency: input.currency },
        {
          accountId: input.fromAccountId,
          amount: negate(input.receivedAmount!).toString(),
          currency: input.receivedCurrency!,
        },
      );
    }

    // A tarifa é um custo real, com categoria própria.
    if (input.feeAmount && input.feeCategoryId) {
      postings.push(
        {
          accountId: input.fromAccountId,
          amount: negate(input.feeAmount).toString(),
          currency: input.currency,
        },
        { categoryId: input.feeCategoryId, amount: input.feeAmount, currency: input.currency },
      );
    }
    return postings;
  }
}
