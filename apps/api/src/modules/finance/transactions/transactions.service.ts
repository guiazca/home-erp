import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService, type PostingInput } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { RefundsService } from '../refunds/refunds.service';
import { expenseAmounts, AMOUNTS_SELECT } from '../refunds/refund-amounts';
import { newId } from '../../../shared/id';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { rateMatchesAmounts } from './exchange-rate-check';
import { requestDigest, sameRequest } from '../ledger/request-digest';
import { carryImportedLines } from '../imports/imported-lines';
import { assertAccountCurrency, assertCategoryType, replayOnKeyRace, upsertMerchant } from './movement-writes';
import { CardStatementPayments } from './card-statement-payments';
import { TransactionCancellation } from './transaction-cancellation';
import { InstallmentPurchases } from './installment-purchases';
import { TransactionClassification } from './transaction-classification';
import { TransactionQueries } from './transaction-queries';
import { add, negate, subtract, toMoneyString, toDecimal } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

/**
 * Operações financeiras de alto nível.
 *
 * Cada operação traduz-se em linhas de livro. As convenções de sinal:
 *
 *   entrada num contentor = positivo    saída = negativo
 *
 *   Despesa        conta   −100   categoria de despesa   +100
 *   Receita        conta  +2000   categoria de receita   −2000
 *   Transferência  conta A −500   conta B                +500
 *   Compra cartão  cartão   −85   categoria de despesa    +85
 *   Pagamento      cartão  +420   conta                  −420
 *
 * Repare no pagamento de fatura: as duas linhas são contas, NENHUMA é
 * categoria. Por isso não pode aparecer em nenhum relatório de despesa. Não é
 * uma regra que alguém tenha de lembrar — é uma consequência da estrutura.
 */
/** The input of a card or account expense. */
type ExpenseInput = Parameters<TransactionsService['createExpense']>[1];

/** Values of a corrected expense, before and after (FIN-021). */
function correctionChanges(
  existing: Prisma.TransactionGetPayload<{ include: { postings: true } }>,
  expense: ExpenseInput,
): Prisma.InputJsonObject {
  const line = existing.postings.find((p) => p.categoryId !== null);
  const before = {
    amount: line?.amount.abs(),
    currency: line?.currency,
    categoryId: line?.categoryId,
    accountId: existing.postings.find((p) => p.accountId !== null)?.accountId,
    date: existing.date,
    description: existing.description,
    responsiblePersonId: existing.responsiblePersonId,
  };
  const after = { ...expense, amount: new Prisma.Decimal(expense.amount) };
  return auditChanges(before, after, Object.keys(before));
}

@Injectable()
export class TransactionsService {
  private readonly queries: TransactionQueries;

  private readonly classification: TransactionClassification;

  private readonly installments: InstallmentPurchases;

  private readonly cancellation: TransactionCancellation;

  private readonly statementPayments: CardStatementPayments;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
    private readonly refunds: RefundsService,
  ) {
    this.queries = new TransactionQueries(prisma);
    this.classification = new TransactionClassification(prisma);
    this.installments = new InstallmentPurchases(prisma, ledger, cards);
    this.cancellation = new TransactionCancellation(prisma, cards, this.queries);
    this.statementPayments = new CardStatementPayments(prisma, ledger, cards, this.cancellation, this.queries);
  }

  // -------------------------------------------------------------------------
  // Despesa e receita
  // -------------------------------------------------------------------------

  async createExpense(
    householdId: string,
    input: {
      accountId?: string;
      cardId?: string;
      categoryId: string;
      amount: string;
      currency: string;
      date: Date;
      description: string;
      merchantName?: string;
      notes?: string;
      tags?: string[];
      idempotencyKey?: string;
      /** Card purchases in another currency (issue #2). `amount` stays the billed amount. */
      originalAmount?: string;
      originalCurrency?: string;
    },
    actorId?: string,
  ): Promise<{ id: string; cardStatementId?: string }> {
    this.assertExpenseInput(input);

    const original = this.originalOf(input);
    if (original && !input.cardId) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ORIGINAL_CURRENCY_CARD_ONLY' });
    }

    // Check for idempotent replay BEFORE the main transaction
    // We'll need the postings to validate, so we compute them first
    let expectedPayingAccountId = input.accountId;
    if (input.cardId) {
      const card = await this.prisma.card.findFirst({
        where: { id: input.cardId, householdId },
        select: { accountId: true },
      });
      if (card) expectedPayingAccountId = card.accountId;
    }

    const expectedAccountLines: Array<[string, string]> = [[expectedPayingAccountId!, negate(input.amount).toString()]];
    const digest = requestDigest('expense', input);
    const replay = () =>
      this.findIdempotentTransaction(
        householdId,
        input.idempotencyKey,
        'EXPENSE',
        input.date,
        expectedAccountLines,
        input.categoryId,
        original,
        digest,
      );
    if (input.idempotencyKey) {
      const existing = await replay();
      if (existing) return existing;
    }

    return replayOnKeyRace(() => this.prisma.$transaction((tx) => this.createExpenseInTx(tx, householdId, input, actorId, digest)), replay);
  }

  /** One account or one card, and no more decimals than the currency has (D8). */
  private assertExpenseInput(input: { accountId?: string; cardId?: string; amount: string; currency: string }): void {
    if (!input.accountId && !input.cardId) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ACCOUNT_OR_CARD_REQUIRED' });
    }
    if (input.accountId && input.cardId) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ACCOUNT_AND_CARD_EXCLUSIVE' });
    }
    assertCurrencyPrecision(input.amount, input.currency, 'amount');
  }

  /**
   * The write of an expense, inside the caller's transaction, so other writes can commit with it
   * (corrections; document approval, FIN-30). It checks its own input: not every caller comes
   * through `createExpense`.
   */
  async createExpenseInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    input: ExpenseInput,
    actorId?: string,
    digest?: string,
  ): Promise<{ id: string; cardStatementId?: string }> {
    this.assertExpenseInput(input);
    const original = this.originalOf(input);
    let payingAccountId = input.accountId;
    let cardStatementId: string | undefined;

    await this.assertCategoryType(tx, householdId, input.categoryId, 'EXPENSE');
    if (input.accountId) {
      await assertAccountCurrency(tx, householdId, input.accountId, input.currency);
      // A charge posted to a card's own account belongs to a statement too.
      cardStatementId = await this.cards.statementForAccount(tx, householdId, input.accountId, input.date);
    }

    if (input.cardId) {
      const card = await tx.card.findFirst({
        where: { id: input.cardId, householdId },
        select: { accountId: true, currency: true },
      });
      if (!card) throw new NotFoundException({ messageCode: 'TRANSACTION_CARD_NOT_FOUND' });
      if (card.currency.toUpperCase() !== input.currency.toUpperCase()) {
        throw new BadRequestException({
          messageCode: 'TRANSACTION_PURCHASE_CURRENCY_NOT_CARD_CURRENCY',
          messageParams: { currency: input.currency.toUpperCase(), cardCurrency: card.currency },
        });
      }
      payingAccountId = card.accountId;
      // A alocação à fatura acontece no domínio.
      cardStatementId = await this.cards.resolveStatement(householdId, input.cardId, input.date, tx);
    }

    const merchantId = input.merchantName ? await upsertMerchant(tx, householdId, input.merchantName) : undefined;

    const namespacedKey = input.idempotencyKey ? `transaction:${householdId}:${input.idempotencyKey}` : undefined;

    const id = await this.ledger.createTransaction(
      {
        householdId,
        kind: 'EXPENSE',
        description: input.description,
        date: input.date,
        notes: input.notes,
        tags: input.tags,
        merchantId,
        cardStatementId,
        actorId,
        idempotencyKey: namespacedKey,
        requestDigest: digest,
        originalAmount: original?.amount,
        originalCurrency: original?.currency,
        postings: [
          {
            accountId: payingAccountId,
            amount: negate(input.amount).toString(),
            currency: input.currency,
          },
          { categoryId: input.categoryId, amount: input.amount, currency: input.currency },
        ],
      },
      tx,
    );

    if (cardStatementId) {
      await this.cards.recalculateStatement(cardStatementId, tx);
    }

    return { id, cardStatementId };
  }

  async createIncome(
    householdId: string,
    input: {
      accountId: string;
      categoryId: string;
      amount: string;
      currency: string;
      date: Date;
      description: string;
      merchantName?: string;
      notes?: string;
      idempotencyKey?: string;
    },
    actorId?: string,
  ): Promise<{ id: string; cardStatementId?: string }> {
    assertCurrencyPrecision(input.amount, input.currency, 'amount');

    // Check for idempotent replay BEFORE the main transaction
    const expectedAccountLines: Array<[string, string]> = [[input.accountId, input.amount]];
    const digest = requestDigest('income', input);
    const replay = () =>
      this.findIdempotentTransaction(
        householdId,
        input.idempotencyKey,
        'INCOME',
        input.date,
        expectedAccountLines,
        input.categoryId,
        null,
        digest,
      );
    if (input.idempotencyKey) {
      const existing = await replay();
      if (existing) return existing;
    }

    return replayOnKeyRace(
      () =>
        this.prisma.$transaction(async (tx) => {
          await this.assertCategoryType(tx, householdId, input.categoryId, 'INCOME');
          await assertAccountCurrency(tx, householdId, input.accountId, input.currency);
          // Money into a card account is a refund to the card (payments are CARD_PAYMENT).
          const cardStatementId = await this.cards.statementForAccount(tx, householdId, input.accountId, input.date);
          const merchantId = input.merchantName ? await upsertMerchant(tx, householdId, input.merchantName) : undefined;

          const namespacedKey = input.idempotencyKey ? `transaction:${householdId}:${input.idempotencyKey}` : undefined;

          const id = await this.ledger.createTransaction(
            {
              householdId,
              kind: 'INCOME',
              description: input.description,
              date: input.date,
              notes: input.notes,
              merchantId,
              cardStatementId,
              actorId,
              idempotencyKey: namespacedKey,
              requestDigest: digest,
              postings: [
                { accountId: input.accountId, amount: input.amount, currency: input.currency },
                {
                  categoryId: input.categoryId,
                  amount: negate(input.amount).toString(),
                  currency: input.currency,
                },
              ],
            },
            tx,
          );
          if (cardStatementId) await this.cards.recalculateStatement(cardStatementId, tx);
          return { id, cardStatementId };
        }),
      replay,
    );
  }

  // -------------------------------------------------------------------------
  // Refund to a credit card (decision C5-A)
  // -------------------------------------------------------------------------

  /**
   * Money returned to a card, recorded from the card itself. It is income on the
   * card account, dated in its cycle. Naming the purchase also links the two, in
   * the same transaction: either both exist or neither. Without a purchase the
   * amount stays unidentified income (ADR-0019).
   */
  async recordCardRefund(
    householdId: string,
    input: {
      cardId: string;
      categoryId: string;
      amount: string;
      date: Date;
      description: string;
      purchaseTransactionId?: string;
      idempotencyKey: string;
    },
    actorId?: string,
  ): Promise<{ id: string; cardStatementId: string; linked: string; unidentified: string; replayed: boolean }> {
    const card = await this.prisma.card.findFirst({
      where: { id: input.cardId, householdId },
      select: { accountId: true, currency: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'TRANSACTION_CARD_NOT_FOUND' });
    // The column is unique across households: the prefix keeps keys independent.
    const key = `card-refund:${householdId}:${input.idempotencyKey}`;

    const digest = requestDigest('card-refund', input);

    const replay = async () => {
      const found = await this.prisma.transaction.findFirst({
        where: { householdId, idempotencyKey: key },
        include: { postings: true, refundsGiven: { where: { unlinkedAt: null } } },
      });
      if (!found) return null;
      const same =
        found.status !== 'CANCELLED' &&
        found.date.getTime() === input.date.getTime() &&
        found.description === input.description &&
        found.postings.some((p) => p.categoryId === input.categoryId) &&
        found.postings.some((p) => p.accountId === card.accountId && p.amount.equals(input.amount)) &&
        (found.refundsGiven[0]?.expenseTransactionId ?? undefined) === input.purchaseTransactionId &&
        (await sameRequest(this.prisma, householdId, found.id, digest));
      if (!same) {
        throw new ConflictException({ messageCode: 'TRANSACTION_REFUND_FORM_ALREADY_RECORDED' });
      }
      const linked = add(...found.refundsGiven.map((l) => l.amount.toString()));
      return {
        id: found.id,
        cardStatementId: found.cardStatementId!,
        linked: toMoneyString(linked),
        unidentified: toMoneyString(subtract(input.amount, linked.toString())),
        replayed: true,
      };
    };

    return idempotentWrite(replay, async () => {
      assertCurrencyPrecision(input.amount, card.currency, 'amount');
      return this.prisma.$transaction(async (tx) => {
        await this.assertCategoryType(tx, householdId, input.categoryId, 'INCOME');
        let linkAmount: Prisma.Decimal | undefined;
        if (input.purchaseTransactionId) {
          // The purchase is locked before the statement: a cancellation takes the same order
          // (purchase, then statement), so the two cannot deadlock (senior review, 01 FIN-07).
          await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${input.purchaseTransactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
          const purchase = await tx.transaction.findFirst({
            where: { id: input.purchaseTransactionId, householdId, postings: { some: { accountId: card.accountId } } },
            select: AMOUNTS_SELECT,
          });
          if (!purchase || purchase.kind !== 'EXPENSE') throw new NotFoundException({ messageCode: 'TRANSACTION_PURCHASE_NOT_ON_CARD' });
          // The link takes what the purchase can still receive; the rest stays unidentified.
          linkAmount = Prisma.Decimal.min(expenseAmounts(purchase).eligible, input.amount);
          if (!linkAmount.greaterThan(0)) {
            throw new BadRequestException({ messageCode: 'TRANSACTION_PURCHASE_FULLY_REFUNDED' });
          }
        }
        const cardStatementId = await this.cards.resolveStatement(householdId, input.cardId, input.date, tx);
        const id = await this.ledger.createTransaction(
          {
            householdId,
            kind: 'INCOME',
            description: input.description,
            date: input.date,
            cardStatementId,
            idempotencyKey: key,
            requestDigest: digest,
            actorId,
            postings: [
              { accountId: card.accountId, amount: input.amount, currency: card.currency },
              { categoryId: input.categoryId, amount: negate(input.amount).toString(), currency: card.currency },
            ],
          },
          tx,
        );
        await this.cards.recalculateStatement(cardStatementId, tx);
        if (linkAmount) {
          await this.refunds.linkInTx(
            tx,
            householdId,
            {
              creditTransactionId: id,
              allocations: [{ expenseTransactionId: input.purchaseTransactionId!, amount: linkAmount.toString() }],
            },
            actorId,
          );
        }
        const linked = linkAmount?.toString() ?? '0';
        return {
          id,
          cardStatementId,
          linked: toMoneyString(linked),
          unidentified: toMoneyString(subtract(input.amount, linked)),
          replayed: false,
        };
      });
    });
  }

  // -------------------------------------------------------------------------
  // Transferência entre contas próprias
  // -------------------------------------------------------------------------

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
      this.findIdempotentTransaction(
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
    input: Parameters<TransactionsService['createTransfer']>[1],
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
      await this.assertCategoryType(tx, householdId, input.feeCategoryId, 'EXPENSE');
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
    input: Parameters<TransactionsService['createTransfer']>[1],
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

  // -------------------------------------------------------------------------
  // Pagamento de fatura de cartão
  // -------------------------------------------------------------------------

  payCardStatement(...args: Parameters<CardStatementPayments['payCardStatement']>) {
    return this.statementPayments.payCardStatement(...args);
  }

  payCardStatementInTx(...args: Parameters<CardStatementPayments['payCardStatementInTx']>) {
    return this.statementPayments.payCardStatementInTx(...args);
  }

  bankExpensesFor(...args: Parameters<CardStatementPayments['bankExpensesFor']>) {
    return this.statementPayments.bankExpensesFor(...args);
  }

  cardPaymentCandidates(...args: Parameters<CardStatementPayments['cardPaymentCandidates']>) {
    return this.statementPayments.cardPaymentCandidates(...args);
  }

  // -------------------------------------------------------------------------
  // Compra parcelada
  // -------------------------------------------------------------------------

  createInstallmentPurchase(...args: Parameters<InstallmentPurchases['createInstallmentPurchase']>) {
    return this.installments.createInstallmentPurchase(...args);
  }

  // -------------------------------------------------------------------------
  // Consultas
  // -------------------------------------------------------------------------

  assertVisible(...args: Parameters<TransactionQueries['assertVisible']>) {
    return this.queries.assertVisible(...args);
  }

  assertPaymentSourcesVisible(...args: Parameters<TransactionQueries['assertPaymentSourcesVisible']>) {
    return this.queries.assertPaymentSourcesVisible(...args);
  }

  assertAccountsVisible(...args: Parameters<TransactionQueries['assertAccountsVisible']>) {
    return this.queries.assertAccountsVisible(...args);
  }

  list(...args: Parameters<TransactionQueries['list']>) {
    return this.queries.list(...args);
  }

  /** Cancela uma transação. Não apaga — preserva o histórico. Invariante I8. */
  async cancel(householdId: string, id: string, reason: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Bloqueia a transação: dois cancelamentos simultâneos não podem ambos
      // passar a verificação de estado.
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const existing = await tx.transaction.findFirst({
        where: { id, householdId },
        include: { postings: true },
      });
      if (!existing) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
      // The movement an active pair created (a transfer or a card payment) is undone through the
      // pair, which puts the originals back (FIN-31, FIN-019).
      const paired = await tx.transferPair.findFirst({
        where: { householdId, transferTransactionId: id, reversedAt: null },
        select: { id: true },
      });
      if (paired) throw new BadRequestException({ messageCode: 'TRANSFER_CANCEL_WHILE_PAIRED' });
      const cancelled = await this.cancelInTx(tx, householdId, existing, reason, actorId);
      return { id: cancelled.id, status: cancelled.status };
    });
  }

  cancelInstallmentPlan(...args: Parameters<TransactionCancellation['cancelInstallmentPlan']>) {
    return this.cancellation.cancelInstallmentPlan(...args);
  }

  cancelInTx(...args: Parameters<TransactionCancellation['cancelInTx']>) {
    return this.cancellation.cancelInTx(...args);
  }

  /**
   * Corrige uma despesa lançada numa conta bancária (issue #7: correções rastreáveis).
   * Não reescreve o movimento: cancela-o com o motivo (revisão e auditoria) e lança o
   * corrigido, na mesma transação. Os dois eventos de auditoria partilham `correlationId`.
   * Fora do âmbito desta versão, recusa-se: cartões, parcelas, faturas, reembolsos,
   * transferências e benefícios. Esses continuam pelo cancelamento e novo lançamento.
   */
  async correct(householdId: string, id: string, input: ExpenseInput & { reason: string }, actorId?: string) {
    if (input.cardId) throw new BadRequestException({ messageCode: 'TRANSACTION_CORRECTION_NOT_SUPPORTED' });
    assertCurrencyPrecision(input.amount, input.currency, 'amount');
    const { reason, ...expense } = input;
    const correlationId = newId();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const existing = await tx.transaction.findFirst({
        where: { id, householdId },
        include: { postings: true },
      });
      if (!existing) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
      await this.assertCorrectable(tx, householdId, existing);

      await this.cancelInTx(tx, householdId, existing, reason, actorId, correlationId);
      const created = await this.createExpenseInTx(tx, householdId, expense, actorId);
      // The corrected movement is the same bank line as the one it replaces. Without this the
      // cancellation frees the line, and loading the statement again records the expense twice
      // (financial audit, FIN-001).
      await carryImportedLines(tx, householdId, [id], created.id);

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.corrected',
          entityType: 'Transaction',
          entityId: created.id,
          reason,
          changedFields: Object.keys(expense).filter((k) => expense[k as keyof typeof expense] !== undefined),
          changes: correctionChanges(existing, expense),
          correlationId,
        },
      });
      return { id: created.id, cancelledId: id, correlationId };
    });
  }

  private async assertCorrectable(
    tx: Prisma.TransactionClient,
    householdId: string,
    existing: Prisma.TransactionGetPayload<{ include: { postings: true } }>,
  ) {
    const outOfScope =
      existing.kind !== 'EXPENSE' ||
      existing.status === 'CANCELLED' ||
      existing.cardStatementId !== null ||
      existing.installmentId !== null ||
      existing.reversalOfId !== null ||
      existing.benefitValidUntil !== null ||
      existing.expectedChargeId !== null;
    if (outOfScope) throw new BadRequestException({ messageCode: 'TRANSACTION_CORRECTION_NOT_SUPPORTED' });

    // Bill settlement lives in `bill_payments` (Transaction.billId is no longer written).
    // Correcting the movement would silently unpay the bill, so it is refused, not carried over.
    const billPayments = await tx.billPayment.count({ where: { householdId, transactionId: existing.id } });
    if (billPayments > 0) throw new BadRequestException({ messageCode: 'TRANSACTION_CORRECTION_NOT_SUPPORTED' });

    const refunds = await tx.refundLink.count({ where: { householdId, expenseTransactionId: existing.id } });
    if (refunds > 0) throw new BadRequestException({ messageCode: 'TRANSACTION_CORRECTION_NOT_SUPPORTED' });

    const accountIds = existing.postings.map((p) => p.accountId).filter((a): a is string => a !== null);
    const accounts = await tx.financialAccount.findMany({ where: { householdId, id: { in: accountIds } }, select: { type: true } });
    if (accounts.some((a) => a.type === 'CREDIT_CARD' || a.type === 'MEAL_BENEFIT')) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_CORRECTION_NOT_SUPPORTED' });
    }
  }

  recategorize(...args: Parameters<TransactionClassification['recategorize']>) {
    return this.classification.recategorize(...args);
  }

  setResponsible(...args: Parameters<TransactionClassification['setResponsible']>) {
    return this.classification.setResponsible(...args);
  }

  proposeRule(...args: Parameters<TransactionClassification['proposeRule']>) {
    return this.classification.proposeRule(...args);
  }

  private assertCategoryType(...args: Parameters<typeof assertCategoryType>) {
    return assertCategoryType(...args);
  }

  /**
   * Validates the optional original amount of a card purchase (issue #2). Returns
   * it normalised, or null when the purchase is not in another currency.
   */
  private originalOf(input: { amount: string; currency: string; originalAmount?: string; originalCurrency?: string }) {
    if (input.originalAmount === undefined && input.originalCurrency === undefined) return null;
    if (!input.originalAmount || !input.originalCurrency) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ORIGINAL_AMOUNT_PAIR' });
    }
    const currency = input.originalCurrency.toUpperCase();
    if (currency === input.currency.toUpperCase()) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ORIGINAL_CURRENCY_SAME_AS_CARD' });
    }
    assertCurrencyPrecision(input.originalAmount, currency, 'originalAmount');
    if (!toDecimal(input.originalAmount).greaterThan(0)) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ORIGINAL_AMOUNT_NOT_POSITIVE' });
    }
    return { amount: toMoneyString(input.originalAmount), currency };
  }

  /**
   * Replays a transaction if the same idempotency key was used before.
   * Returns null if no previous transaction with this key exists.
   * Throws ConflictException if the key exists but with different data.
   */
  private async findIdempotentTransaction(
    householdId: string,
    idempotencyKey: string | undefined,
    expectedKind: 'EXPENSE' | 'INCOME' | 'TRANSFER',
    expectedDate: Date,
    expectedAccountLines: Array<[accountId: string, amount: string]>,
    expectedCategoryId?: string,
    /** Null when the purchase has no original currency: a stored one would then differ. */
    expectedOriginal: { amount: string; currency: string } | null = null,
    digest?: string,
  ): Promise<{ id: string; cardStatementId?: string } | null> {
    if (!idempotencyKey) return null;

    const key = `transaction:${householdId}:${idempotencyKey}`;
    const found = await this.prisma.transaction.findFirst({
      where: { householdId, idempotencyKey: key },
      include: { postings: true },
    });

    if (!found) return null;

    // Validate that the shape matches, or reject the conflicting request
    const lines = (list: Array<[string, string]>) =>
      list
        .map(([account, amount]) => `${account}:${toMoneyString(amount)}`)
        .sort()
        .join('|');

    const actualAccountLines = found.postings
      .filter((p) => p.accountId)
      .map((p) => [p.accountId!, p.amount.toString()] as [string, string]);

    // A row without an original currency has no original amount, whether the column is null or absent.
    const stored =
      found.originalCurrency && found.originalAmount ? { amount: found.originalAmount.toString(), currency: found.originalCurrency } : null;
    const originalSame =
      expectedOriginal === null
        ? stored === null
        : stored !== null &&
          stored.currency === expectedOriginal.currency &&
          new Prisma.Decimal(stored.amount).equals(toDecimal(expectedOriginal.amount).toString());

    const same =
      found.kind === expectedKind &&
      found.status !== 'CANCELLED' &&
      found.date.getTime() === expectedDate.getTime() &&
      (expectedCategoryId === undefined || found.postings.some((p) => p.categoryId === expectedCategoryId)) &&
      lines(expectedAccountLines) === lines(actualAccountLines) &&
      originalSame;

    if (!same || (digest !== undefined && !(await sameRequest(this.prisma, householdId, found.id, digest)))) {
      throw new ConflictException({ messageCode: 'TRANSACTION_MOVEMENT_FORM_ALREADY_RECORDED' });
    }

    // Return the existing transaction data
    return { id: found.id, ...(found.cardStatementId ? { cardStatementId: found.cardStatementId } : {}) };
  }
}
