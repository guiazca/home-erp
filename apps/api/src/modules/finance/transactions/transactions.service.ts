import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService, type PostingInput } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { RefundsService } from '../refunds/refunds.service';
import { expenseAmounts, AMOUNTS_SELECT } from '../refunds/refund-amounts';
import { statementOutstanding } from '../cards/statement-math';
import { newId } from '../../../shared/id';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { rateMatchesAmounts } from './exchange-rate-check';
import { requestDigest, sameRequest } from '../ledger/request-digest';
import { carryImportedLines } from '../imports/imported-lines';
import { assertPerson } from '../../../platform/people/assert-person';
import { closeDebitAlerts } from '../contracts/debit-alerts';
import { textOrCode } from '../../../shared/error-catalog';
import { releaseCharge } from '../recurring/charge-alerts';
import { revokeStaleAdjustments } from '../contracts/bill-settlement';
import { releaseLinksForCancellation } from '../refunds/refund-guards';
import { snapshotOf } from './transaction-snapshot';
import { firstMatchingRule, matchesRule, proposePattern } from '../categorization/rule-matcher';
import { formatIso, installmentCycles } from '../../../shared/dates';
import { add, negate, splitIntoInstallments, subtract, toMoneyString, minorUnits, toDecimal, moneyText } from '../../../shared/money';
import { hiddenAccountIds, noHiddenPostings, type Viewer } from '../../../platform/visibility/holder-visibility';
import { likeLiteral } from '../../../shared/like';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { transferLegs } from '../../../shared/transfer-legs';
import { actorTypeOf } from '../../../shared/audit-actor';
import { RULE_ORDER } from '../categorization/rule-order';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

/** Same window the import uses to match a bank line with a recorded movement (five days each side). */
const BANK_MATCH_WINDOW_MS = 5 * 86_400_000;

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
/** Most recent movements counted when proposing a rule (a suggestion, not a listing). */
const SIMILAR_ANALYSIS_LIMIT = 2000;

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
    private readonly refunds: RefundsService,
  ) {}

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

    return this.replayOnKeyRace(
      () => this.prisma.$transaction((tx) => this.createExpenseInTx(tx, householdId, input, actorId, digest)),
      replay,
    );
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
      await this.assertAccountCurrency(tx, householdId, input.accountId, input.currency);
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
      cardStatementId = await this.cards.resolveStatement(input.cardId, input.date, tx);
    }

    const merchantId = input.merchantName ? await this.upsertMerchant(tx, householdId, input.merchantName) : undefined;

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

    return this.replayOnKeyRace(
      () =>
        this.prisma.$transaction(async (tx) => {
          await this.assertCategoryType(tx, householdId, input.categoryId, 'INCOME');
          await this.assertAccountCurrency(tx, householdId, input.accountId, input.currency);
          // Money into a card account is a refund to the card (payments are CARD_PAYMENT).
          const cardStatementId = await this.cards.statementForAccount(tx, householdId, input.accountId, input.date);
          const merchantId = input.merchantName ? await this.upsertMerchant(tx, householdId, input.merchantName) : undefined;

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
        const cardStatementId = await this.cards.resolveStatement(input.cardId, input.date, tx);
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

    return this.replayOnKeyRace(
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
    await this.assertAccountCurrency(tx, householdId, input.fromAccountId, input.currency);
    await this.assertAccountCurrency(tx, householdId, input.toAccountId, isCrossCurrency ? input.receivedCurrency! : input.currency);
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

  /**
   * Liquida a dívida do cartão. NÃO é uma despesa.
   *
   * A despesa já aconteceu na compra. Isto move dinheiro da conta para o
   * passivo, reduzindo-o.
   */
  async payCardStatement(
    householdId: string,
    input: {
      cardId: string;
      fromAccountId: string;
      amount: string;
      date: Date;
      statementId?: string;
      notes?: string;
      /** The person accepts that what the statement does not ask for becomes credit. */
      allowExcess?: boolean;
      /** Sending the same form twice records one payment. */
      idempotencyKey?: string;
      /** The bank expense already holding this debit, replaced by the payment (never automatic). */
      linkToTransactionId?: string;
      /** The person states the payment is a distinct movement from the bank expense. */
      separateMovement?: boolean;
    },
    actorId?: string,
  ): Promise<{ id: string }> {
    if (!input.idempotencyKey) {
      return this.prisma.$transaction((tx) => this.payCardStatementInTx(tx, householdId, input, actorId, { typed: true }));
    }
    // The column is unique across households: the prefix keeps keys independent.
    const key = `card-payment:${householdId}:${input.idempotencyKey}`;
    const digest = requestDigest('card-payment', input);
    const replay = async () => {
      const found = await this.prisma.transaction.findFirst({
        where: { householdId, idempotencyKey: key },
        include: { postings: true, cardStatement: { select: { cardId: true } } },
      });
      if (!found) return null;
      const same =
        found.status !== 'CANCELLED' &&
        found.date.getTime() === input.date.getTime() &&
        found.cardStatement?.cardId === input.cardId &&
        (input.statementId === undefined || found.cardStatementId === input.statementId) &&
        found.postings.some((p) => p.accountId === input.fromAccountId && p.amount.negated().equals(input.amount)) &&
        (await sameRequest(this.prisma, householdId, found.id, digest));
      if (!same) {
        throw new ConflictException({ messageCode: 'TRANSACTION_PAYMENT_FORM_ALREADY_RECORDED' });
      }
      return { id: found.id };
    };
    return idempotentWrite(replay, () =>
      this.prisma.$transaction((tx) =>
        this.payCardStatementInTx(tx, householdId, input, actorId, { idempotencyKey: key, requestDigest: digest, typed: true }),
      ),
    );
  }

  /**
   * The only way a statement payment is written, also from an imported line or a
   * reconciled pair, so the limit and the card lock are the same everywhere.
   */
  async payCardStatementInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    input: Parameters<TransactionsService['payCardStatement']>[1],
    actorId?: string,
    /** `typed`: the amount was entered by a person (D8 applies); imports and pairings are not. */
    /** `description`: the text of an imported statement line, kept instead of the generated one. */
    options: {
      provenance?: 'NORMALIZED';
      importedRecordId?: string;
      idempotencyKey?: string;
      requestDigest?: string;
      typed?: boolean;
      description?: string;
    } = {},
  ): Promise<{ id: string }> {
    const { typed, ...origin } = options;
    const card = await tx.card.findFirst({
      where: { id: input.cardId, householdId },
      select: { accountId: true, currency: true, name: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'TRANSACTION_CARD_NOT_FOUND' });
    // O pagamento sai de uma conta na moeda do cartão.
    await this.assertAccountCurrency(tx, householdId, input.fromAccountId, card.currency);
    // Paid with money held: a card (this one or another) cannot settle a statement.
    const source = await tx.financialAccount.findFirst({
      where: { id: input.fromAccountId, householdId, kind: 'ASSET' },
      select: { id: true },
    });
    if (!source) throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_ASSET_ACCOUNT_REQUIRED' });

    // Locked before reading what is owed: two simultaneous payments must not
    // both fit in the same debt and exceed it together.
    await this.cards.lockCard(input.cardId, tx);
    // A person's payment may repeat a debit already in the ledger as an expense of
    // this account (its statement imported first). It is shown, never booked over.
    let bankExpense: { id: string; importedRecordId: string | null } | null = null;
    let declaredSeparate = false;
    if (typed) {
      await tx.$queryRaw`SELECT id FROM finance.financial_accounts WHERE id = ${input.fromAccountId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      const matches = (await this.bankExpensesFor(tx, householdId, input.fromAccountId, input.amount, input.date)).map(
        (p) => p.transaction,
      );
      if (input.linkToTransactionId && input.separateMovement) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_LINK_OR_OTHER' });
      }
      if (input.linkToTransactionId) {
        bankExpense = matches.find((m) => m.id === input.linkToTransactionId) ?? null;
        if (!bankExpense) throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_EXPENSE_NOT_MATCHED' });
      } else if (matches.length > 0) {
        if (!input.separateMovement) {
          // The code lets the screen tell this refusal (FIN-016) from other 409s. No amount in the text:
          // the screen formats it in the card's currency and locale.
          throw new ConflictException({
            messageCode: 'TRANSACTION_PAYMENT_BANK_EXPENSE_DUPLICATE',
            messageParams: { description: matches[0]!.description },
            code: 'CARD_PAYMENT_BANK_EXPENSE',
          });
        }
        declaredSeparate = true;
      }
    }
    // Without a statement, the payment goes to the oldest one still owing
    // (never to the one of the payment date's cycle).
    const statements = await tx.cardStatement.findMany({
      where: { cardId: input.cardId, card: { householdId } },
      orderBy: { closingDate: 'asc' },
    });
    const oldestOwing = statements.find((s) => statementOutstanding(s).greaterThan(0));
    const target = input.statementId ? statements.find((s) => s.id === input.statementId) : oldestOwing;
    if (input.statementId && !target) throw new NotFoundException({ messageCode: 'TRANSACTION_BILL_NOT_FOUND' });
    if (!target && !input.allowExcess) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_NOTHING_OUTSTANDING' });
    }
    const outstanding = target ? statementOutstanding(target) : new Prisma.Decimal(0);
    // A historical sub-cent residue can still be paid off, to the last unit.
    if (typed) assertCurrencyPrecision(input.amount, card.currency, 'amount', outstanding.toString());
    if (new Prisma.Decimal(input.amount).greaterThan(outstanding)) {
      if (!input.allowExcess) {
        throw new BadRequestException({
          messageCode: 'TRANSACTION_PAYMENT_EXCEEDS_OUTSTANDING',
          messageParams: { amount: moneyText(input.amount, card.currency), outstanding: moneyText(outstanding, card.currency) },
        });
      }
      // Credit only moves forward: paid on a later statement it would leave an older one owing.
      if (target && oldestOwing && oldestOwing.closingDate < target.closingDate) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_PREVIOUS_BILL_OUTSTANDING' });
      }
    }
    // Nothing owed at all: an advance, placed where its credit reaches what follows.
    const statementId = target?.id ?? (await this.cards.resolveLastClosedStatement(input.cardId, input.date, tx));

    if (bankExpense) {
      // Locked and read again: a cancel that ran meanwhile locks only the transaction, not the
      // account, so the expense may already be cancelled (senior review, 01 FIN-23).
      const [current] = await tx.$queryRaw<
        Array<{ status: string }>
      >`SELECT status FROM finance.transactions WHERE id = ${bankExpense.id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      if (!current || current.status === 'CANCELLED') {
        throw new BadRequestException({ messageCode: 'TRANSACTION_PAYMENT_EXPENSE_NOT_MATCHED' });
      }
      // Cancelled, not deleted: the expense stays in the history with its reason.
      const expense = await tx.transaction.findUniqueOrThrow({ where: { id: bankExpense.id }, include: { postings: true } });
      await this.cancelInTx(tx, householdId, expense, textOrCode('TRANSACTION_CANCEL_CARD_PAYMENT_REASON', { card: card.name }), actorId);
    }

    const id = await this.ledger.createTransaction(
      {
        householdId,
        kind: 'CARD_PAYMENT',
        description: options.description ?? textOrCode('TRANSACTION_CARD_PAYMENT_DESCRIPTION', { cardName: card.name }),
        date: input.date,
        notes: input.notes,
        cardStatementId: statementId,
        ...origin,
        actorId,
        postings: [
          // Reduz a dívida do cartão.
          { accountId: card.accountId, amount: input.amount, currency: card.currency },
          // Sai da conta de pagamento.
          {
            accountId: input.fromAccountId,
            amount: negate(input.amount).toString(),
            currency: card.currency,
          },
        ],
      },
      tx,
    );

    // The imported line keeps its trail: it now points to the payment that replaced its debit.
    if (bankExpense?.importedRecordId) {
      await tx.importedRecordLink.create({
        data: { id: newId(), householdId, importedRecordId: bankExpense.importedRecordId, transactionId: id },
      });
    }
    if (declaredSeparate) {
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'card_payment.separate_movement_declared',
          entityType: 'Transaction',
          entityId: id,
          reason: textOrCode('TRANSACTION_PAYMENT_SEPARATE_MOVEMENT_AUDIT'),
        },
      });
    }

    await this.cards.recalculateStatement(statementId, tx);
    return { id };
  }

  /**
   * Bank expenses of this account that may hold the debit of a statement payment:
   * same amount, within the window the import uses. Read-only; a payment shows them
   * and never books over them by itself.
   */
  async bankExpensesFor(tx: Prisma.TransactionClient, householdId: string, fromAccountId: string, amount: string, date: Date) {
    return tx.posting.findMany({
      where: {
        accountId: fromAccountId,
        amount: new Prisma.Decimal(amount).negated(),
        transaction: {
          householdId,
          kind: 'EXPENSE',
          status: { not: 'CANCELLED' },
          date: { gte: new Date(date.getTime() - BANK_MATCH_WINDOW_MS), lte: new Date(date.getTime() + BANK_MATCH_WINDOW_MS) },
        },
      },
      select: { transaction: { select: { id: true, date: true, description: true, importedRecordId: true } } },
    });
  }

  /** What the payment form shows before it is sent: the same candidates the write checks. */
  async cardPaymentCandidates(householdId: string, viewer: Viewer, input: { fromAccountId: string; amount: string; date: Date }) {
    await this.assertAccountsVisible(householdId, [input.fromAccountId], viewer);
    const rows = await this.bankExpensesFor(this.prisma, householdId, input.fromAccountId, input.amount, input.date);
    return rows.map(({ transaction: t }) => ({
      id: t.id,
      date: formatIso(t.date),
      description: t.description,
    }));
  }

  // -------------------------------------------------------------------------
  // Compra parcelada
  // -------------------------------------------------------------------------

  /**
   * Regista a compra UMA vez e deriva a série de parcelas.
   *
   * Cada parcela é alocada à fatura do seu vencimento e lançada logo como despesa,
   * com essa data (estado BILLED): as futuras já contam nos relatórios do seu mês.
   */
  async createInstallmentPurchase(
    householdId: string,
    input: {
      cardId: string;
      categoryId: string;
      totalAmount: string;
      installmentCount: number;
      currency: string;
      purchaseDate: Date;
      /** Mês ('YYYY-MM') em que fecha a fatura da 1.ª parcela; por omissão, o ciclo da compra. */
      firstStatementMonth?: string;
      description: string;
      merchantName?: string;
      financedAmount?: string;
      /** One per filled-in form: the same key records one plan (financial audit, FIN-002). */
      idempotencyKey?: string;
    },
    actorId?: string,
  ): Promise<{ planId: string; installments: number }> {
    if (input.installmentCount < 1 || input.installmentCount > 120) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_INSTALMENTS_RANGE' });
    }
    assertCurrencyPrecision(input.totalAmount, input.currency, 'totalAmount');
    // The body allows null on optional fields: the same as leaving them out.
    if (input.financedAmount) {
      assertCurrencyPrecision(input.financedAmount, input.currency, 'financedAmount');
    }
    const total = toDecimal(input.totalAmount);
    const financedTotal = toDecimal(input.financedAmount ?? input.totalAmount);
    if (!total.greaterThan(0)) throw new BadRequestException({ messageCode: 'TRANSACTION_TOTAL_NOT_POSITIVE' });
    // The difference to the purchase is the cost of financing it: never negative.
    if (financedTotal.lessThan(total)) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_FINANCED_BELOW_PURCHASE' });
    }
    // Every installment is at least one minor unit of the currency.
    const smallest = new Prisma.Decimal(10).pow(-minorUnits(input.currency)).times(input.installmentCount);
    if (new Prisma.Decimal(financedTotal.toString()).lessThan(smallest)) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_INSTALMENTS_TOO_MANY', messageParams: { count: input.installmentCount } });
    }
    // The adjustment moves the first statement around the purchase, not before its month.
    const purchaseMonth = input.purchaseDate.toISOString().slice(0, 7);
    if (input.firstStatementMonth && input.firstStatementMonth < purchaseMonth) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_FIRST_INSTALMENT_BILL_TOO_EARLY' });
    }

    // The key lives on the movement of the first installment: the column is unique across
    // households, so the prefix keeps keys independent, and no second plan can be committed.
    const key = input.idempotencyKey ? `installment-purchase:${householdId}:${input.idempotencyKey}` : undefined;
    const digest = requestDigest('installment-purchase', input);
    const replay = async () => {
      if (!key) return null;
      const found = await this.prisma.transaction.findFirst({
        where: { householdId, idempotencyKey: key },
        select: { id: true, postings: { select: { categoryId: true } }, installment: { select: { plan: true } } },
      });
      if (!found) return null;
      const plan = found.installment?.plan;
      // The first statement month is not stored on the plan: only the digest compares it.
      const same =
        plan !== undefined &&
        plan.cardId === input.cardId &&
        plan.principalAmount.equals(total.toString()) &&
        plan.financedAmount.equals(financedTotal.toString()) &&
        plan.currency === input.currency.toUpperCase() &&
        plan.installmentCount === input.installmentCount &&
        plan.purchaseDate.getTime() === input.purchaseDate.getTime() &&
        plan.description === input.description &&
        (plan.merchantName ?? undefined) === (input.merchantName ?? undefined) &&
        found.postings.some((p) => p.categoryId === input.categoryId) &&
        (await sameRequest(this.prisma, householdId, found.id, digest));
      if (!same) throw new ConflictException({ messageCode: 'TRANSACTION_INSTALMENT_FORM_ALREADY_RECORDED' });
      return { planId: plan.id, installments: plan.installmentCount };
    };

    return idempotentWrite(replay, () => this.recordInstallmentPurchase(householdId, input, key, digest, actorId));
  }

  private recordInstallmentPurchase(
    householdId: string,
    input: Parameters<TransactionsService['createInstallmentPurchase']>[1],
    idempotencyKey: string | undefined,
    digest: string,
    actorId?: string,
  ): Promise<{ planId: string; installments: number }> {
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.findFirst({
        where: { id: input.cardId, householdId },
        select: { accountId: true, closingDay: true, dueDay: true, currency: true },
      });
      if (!card) throw new NotFoundException({ messageCode: 'TRANSACTION_CARD_NOT_FOUND' });
      if (card.currency.toUpperCase() !== input.currency.toUpperCase()) {
        throw new BadRequestException({
          messageCode: 'TRANSACTION_PURCHASE_CURRENCY_NOT_CARD_CURRENCY',
          messageParams: { currency: input.currency.toUpperCase(), cardCurrency: card.currency },
        });
      }
      await this.assertCategoryType(tx, householdId, input.categoryId, 'EXPENSE');

      const financed = input.financedAmount ?? input.totalAmount;

      // A divisão coloca os cêntimos residuais na última parcela.
      const amounts = splitIntoInstallments(financed, input.installmentCount, input.currency);

      // A 1.ª parcela entra na fatura do ciclo da compra (ou na indicada
      // explicitamente); as seguintes, uma fatura por mês.
      const cycles = installmentCycles(input.purchaseDate, input.installmentCount, card.closingDay, card.dueDay, input.firstStatementMonth);
      const firstDue = cycles[0]!.dueDate;

      const planId = newId();
      // Card first, then merchant, like a single card purchase: the other order deadlocks.
      await this.cards.lockCard(input.cardId, tx);
      const merchantId = input.merchantName ? await this.upsertMerchant(tx, householdId, input.merchantName) : undefined;

      await tx.installmentPlan.create({
        data: {
          id: planId,
          householdId,
          cardId: input.cardId,
          description: input.description,
          merchantName: input.merchantName,
          principalAmount: new Prisma.Decimal(input.totalAmount),
          financedAmount: new Prisma.Decimal(financed),
          currency: input.currency.toUpperCase(),
          installmentCount: input.installmentCount,
          firstDueDate: firstDue,
          purchaseDate: input.purchaseDate,
        },
      });

      // Lote (PRF-003, #156): uma consulta para as faturas, uma para as prestações e
      // uma para os movimentos e a auditoria, em vez de seis a sete por prestação.
      const statementIds = await this.cards.resolveStatementsForCycles(input.cardId, cycles, card.currency, tx);
      const installmentIds = amounts.map(() => newId());
      await tx.installment.createMany({
        data: amounts.map((amount, index) => ({
          id: installmentIds[index]!,
          planId,
          sequence: index + 1,
          amount: new Prisma.Decimal(amount.toString()),
          currency: input.currency.toUpperCase(),
          dueDate: cycles[index]!.dueDate,
          status: 'BILLED' as const,
          cardStatementId: statementIds[index]!,
        })),
      });

      // Cada parcela é um evento no livro, ligado à sua origem única.
      await this.ledger.createTransactionsBatch(
        amounts.map((amount, index) => ({
          householdId,
          kind: 'EXPENSE' as const,
          description: `${input.description} (${index + 1}/${input.installmentCount})`,
          date: cycles[index]!.dueDate,
          merchantId,
          cardStatementId: statementIds[index]!,
          installmentId: installmentIds[index]!,
          idempotencyKey: index === 0 ? idempotencyKey : undefined,
          requestDigest: digest,
          actorId,
          postings: [
            {
              accountId: card.accountId,
              amount: negate(amount.toString()).toString(),
              currency: input.currency,
            },
            {
              categoryId: input.categoryId,
              amount: amount.toString(),
              currency: input.currency,
            },
          ],
        })),
        tx,
      );

      await this.cards.recalculateCard(input.cardId, tx);

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'installment_plan.created',
          entityType: 'InstallmentPlan',
          entityId: planId,
        },
      });

      return { planId, installments: input.installmentCount };
    });
  }

  // -------------------------------------------------------------------------
  // Consultas
  // -------------------------------------------------------------------------

  /**
   * Movimento de outro agregado, ou inexistente, é 404. Com visibilidade global
   * (ADR-0050) nenhum movimento do agregado fica oculto, por isso o teste de
   * pertença ao agregado tem de acontecer aqui e não só no filtro por titular.
   */
  async assertVisible(householdId: string, transactionId: string, viewer: Viewer): Promise<void> {
    const owned = await this.prisma.transaction.count({ where: { id: transactionId, householdId } });
    if (owned === 0) throw new NotFoundException({ messageCode: 'TRANSACTION_MOVEMENT_NOT_FOUND' });
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    if (hidden.length === 0) return;
    const touched = await this.prisma.posting.count({
      where: { transactionId, transaction: { householdId }, accountId: { in: hidden } },
    });
    if (touched > 0) throw new NotFoundException({ messageCode: 'TRANSACTION_MOVEMENT_NOT_FOUND' });
  }

  /** Contas usadas numa escrita (conta, cartão, origem, destino): todas visíveis (ADR-0050). */
  async assertPaymentSourcesVisible(
    householdId: string,
    src: { accountId?: string; cardId?: string; fromAccountId?: string; toAccountId?: string },
    viewer: Viewer,
  ): Promise<void> {
    const ids = [src.accountId, src.fromAccountId, src.toAccountId];
    if (src.cardId) {
      const card = await this.prisma.card.findFirst({ where: { id: src.cardId, householdId }, select: { accountId: true } });
      if (card) ids.push(card.accountId);
    }
    await this.assertAccountsVisible(householdId, ids, viewer);
  }

  async assertAccountsVisible(householdId: string, accountIds: Array<string | undefined>, viewer: Viewer): Promise<void> {
    const ids = accountIds.filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    const hidden = new Set(await hiddenAccountIds(this.prisma, householdId, viewer));
    if (ids.some((id) => hidden.has(id))) throw new NotFoundException({ messageCode: 'TRANSACTION_ACCOUNT_NOT_FOUND' });
  }

  async list(
    householdId: string,
    viewer: Viewer,
    filters: {
      from?: Date;
      to?: Date;
      /** Only movements bought by this day: an installment by its purchase date, anything else by its date. */
      purchasedTo?: Date;
      accountId?: string;
      categoryId?: string;
      holderPersonId?: string;
      responsiblePersonId?: string;
      kind?: string;
      search?: string;
      limit?: number;
      cursor?: string;
    },
  ) {
    const limit = Math.min(filters.limit ?? 50, 200);
    // Movements that touch an account the viewer cannot see are not listed at all (ADR-0050).
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);

    const where: Prisma.TransactionWhereInput = {
      householdId,
      status: { not: 'CANCELLED' },
      AND: [noHiddenPostings(hidden)],
      ...(filters.responsiblePersonId ? { responsiblePersonId: filters.responsiblePersonId } : {}),
      ...(filters.from || filters.to
        ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
      ...(filters.purchasedTo
        ? {
            OR: [
              { installment: { is: null }, date: { lte: filters.purchasedTo } },
              { installment: { plan: { purchaseDate: { lte: filters.purchasedTo } } } },
            ],
          }
        : {}),
      ...(filters.kind ? { kind: filters.kind as Prisma.EnumTransactionKindFilter } : {}),
      ...(filters.search ? { description: { contains: likeLiteral(filters.search), mode: 'insensitive' } } : {}),
      ...(filters.accountId || filters.categoryId || filters.holderPersonId
        ? {
            postings: {
              some: {
                ...(filters.accountId ? { accountId: filters.accountId } : {}),
                // Person filter is a view filter only: the account owner (never access control).
                ...(filters.holderPersonId ? { account: { holderPersonId: filters.holderPersonId } } : {}),
                ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
              },
            },
          }
        : {}),
    };

    // The cursor only marks a position. It must be a row of this household: the
    // position of any other row would show where it sorts among the caller's rows.
    if (filters.cursor) {
      const owned = await this.prisma.transaction.findFirst({
        where: { id: filters.cursor, householdId },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const rows = await this.prisma.transaction.findMany({
      // The cursor row may have left the filter since the previous page (cancelled,
      // recategorized). It stays in the query so that `skip: 1` drops it, not the next row.
      where: filters.cursor ? { householdId, OR: [where, { id: filters.cursor }] } : where,
      include: {
        postings: {
          include: {
            account: { select: { id: true, name: true, kind: true, currency: true } },
            category: { select: { id: true, name: true, type: true } },
          },
        },
        merchant: { select: { name: true } },
        // An active pair whose result this movement is (FIN-019).
        pairsAsTransfer: { where: { reversedAt: null }, select: { id: true } },
        installment: {
          include: { plan: { select: { id: true, installmentCount: true, description: true, purchaseDate: true } } },
        },
        refundsReceived: { where: { unlinkedAt: null }, select: { amount: true } },
        refundsGiven: { where: { unlinkedAt: null }, select: { amount: true } },
        _count: { select: { refundsReceived: true, refundsGiven: true } },
      },
      // `id` makes the order total. Without it the cursor skips and repeats tied
      // rows, and Prisma pages in memory instead of sending a LIMIT.
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: page.map((t) => this.presentTransaction(t)),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
    };
  }

  private presentTransaction(t: {
    id: string;
    kind: string;
    status: string;
    description: string;
    date: Date;
    merchant: { name: string } | null;
    installment: { sequence: number; plan: { id: string; installmentCount: number; description: string; purchaseDate: Date } } | null;
    reversalOfId?: string | null;
    responsiblePersonId?: string | null;
    pairsAsTransfer?: { id: string }[];
    refundsReceived: { amount: Prisma.Decimal }[];
    refundsGiven: { amount: Prisma.Decimal }[];
    _count: { refundsReceived: number; refundsGiven: number };
    postings: Array<{
      amount: Prisma.Decimal;
      currency: string;
      account: { id: string; name: string; kind: string; currency: string } | null;
      category: { id: string; name: string; type: string } | null;
    }>;
  }) {
    // A transfer shows the capital sent. Its only category line is the fee's,
    // which is neither the amount nor the category of the transfer (D15).
    const legs = t.kind === 'TRANSFER' ? transferLegs(t.postings) : undefined;
    const categoryPosting = legs ? undefined : t.postings.find((p) => p.category);
    // Capital lines first, so each account is listed with what it sent or received.
    const accountPostings = [legs?.sent, legs?.received, ...t.postings].filter((p): p is NonNullable<typeof p> => !!p?.account);

    // O valor apresentado é o da linha de categoria quando existe; numa
    // transferência é o enviado, e nos restantes casos a linha de saída.
    const shown = categoryPosting ?? legs?.sent ?? accountPostings.find((p) => p.amount.isNegative());
    const signedAmount = shown?.amount ?? new Prisma.Decimal(0);

    return {
      id: t.id,
      kind: t.kind,
      status: t.status,
      description: t.description,
      date: formatIso(t.date),
      /** The result of an active pairing: undone by unpairing, never by cancelling. */
      paired: (t.pairsAsTransfer?.length ?? 0) > 0,
      merchant: t.merchant?.name ?? null,
      category: categoryPosting?.category
        ? { id: categoryPosting.category.id, name: categoryPosting.category.name, type: categoryPosting.category.type }
        : null,
      // A cross-currency transfer has two postings per account (own currency
      // first, then the counterpart leg): list each account once.
      accounts: accountPostings
        .filter((p, i, all) => all.findIndex((q) => q.account!.id === p.account!.id) === i)
        .map((p) => ({
          id: p.account!.id,
          name: p.account!.name,
          kind: p.account!.kind,
          amount: toMoneyString(p.amount.toString()),
        })),
      amount: toMoneyString(signedAmount.abs().toString()),
      currency: shown?.currency ?? accountPostings[0]?.currency ?? 'EUR',
      /** A cross-currency transfer: what the destination account received, in its own currency. */
      received:
        legs?.received && legs.received.currency !== (shown?.currency ?? legs.sent?.currency)
          ? {
              amount: toMoneyString(new Prisma.Decimal(legs.received.amount.toString()).abs().toString()),
              currency: legs.received.currency,
            }
          : null,
      /** Active refund links: money received for this expense, or the part of this credit already identified. */
      refundLinked: toMoneyString(add(...[...t.refundsReceived, ...t.refundsGiven].map((l) => l.amount.toString()))),
      /** True when there are links to look at, including undone ones. */
      refundHistory: t._count.refundsReceived + t._count.refundsGiven > 0,
      /** Set when this movement reverses a previous purchase. */
      reversalOfId: t.reversalOfId ?? null,
      responsiblePersonId: t.responsiblePersonId ?? null,
      installment: t.installment
        ? {
            planId: t.installment.plan.id,
            sequence: t.installment.sequence,
            total: t.installment.plan.installmentCount,
            planDescription: t.installment.plan.description,
            purchaseDate: formatIso(t.installment.plan.purchaseDate),
          }
        : null,
    };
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

  /**
   * Voids a whole installment purchase (financial audit, FIN-027): every installment still
   * standing is cancelled in one database transaction, or none is.
   */
  async cancelInstallmentPlan(householdId: string, planId: string, reason: string, viewer: Viewer, actorId?: string) {
    const found = await this.prisma.installmentPlan.findFirst({
      where: { id: planId, householdId },
      select: { card: { select: { accountId: true } } },
    });
    if (!found) throw new NotFoundException({ messageCode: 'TRANSACTION_INSTALMENT_PLAN_NOT_FOUND' });
    await this.assertAccountsVisible(householdId, [found.card?.accountId], viewer);

    const correlationId = newId();
    return this.prisma.$transaction(
      async (tx) => {
        // The movements first, then the card: the order of a single cancellation.
        await tx.$queryRaw`
          SELECT t.id FROM finance.transactions t JOIN finance.installments i ON i.id = t."installmentId"
          WHERE i."planId" = ${planId}::uuid AND t."householdId" = ${householdId}::uuid
          ORDER BY t.id FOR UPDATE OF t`;
        const standing = await tx.transaction.findMany({
          where: { householdId, installment: { planId }, status: { not: 'CANCELLED' } },
          include: { postings: true, installment: { select: { sequence: true, plan: { select: { installmentCount: true } } } } },
          orderBy: { installment: { sequence: 'asc' } },
        });
        if (standing.length === 0) throw new BadRequestException({ messageCode: 'TRANSACTION_INSTALMENT_PLAN_ALREADY_CANCELLED' });

        const ids = standing.map((t) => t.id);
        const blocker =
          (await tx.refundLink
            .findFirst({
              where: { householdId, expenseTransactionId: { in: ids }, unlinkedAt: null },
              select: { expenseTransactionId: true },
            })
            ?.then((l) => l?.expenseTransactionId)) ??
          (await tx.transaction
            .findFirst({ where: { householdId, reversalOfId: { in: ids }, status: { not: 'CANCELLED' } }, select: { reversalOfId: true } })
            .then((r) => r?.reversalOfId));
        const blocked = standing.find((t) => t.id === blocker);
        if (blocked) {
          throw new BadRequestException({
            messageCode: 'TRANSACTION_INSTALMENT_PLAN_REFUNDED',
            messageParams: { sequence: blocked.installment!.sequence, total: blocked.installment!.plan.installmentCount },
          });
        }

        const statements = new Set<string>();
        for (const movement of standing) {
          // Statements are recalculated once, below, not once per installment.
          await this.cancelInTx(tx, householdId, movement, reason, actorId, correlationId, statements);
        }
        const [statementId] = statements;
        // Every installment of a plan is on the same card.
        if (statementId) await this.cards.recalculateStatement(statementId, tx);
        await tx.installment.updateMany({ where: { planId }, data: { status: 'CANCELLED' } });
        await tx.installmentPlan.update({ where: { id: planId }, data: { isCancelled: true } });
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: actorTypeOf(actorId),
            actorId,
            action: 'installment_plan.cancelled',
            entityType: 'InstallmentPlan',
            entityId: planId,
            reason,
            changedFields: ['isCancelled'],
            changes: auditChanges({ isCancelled: false }, { isCancelled: true }, ['isCancelled']),
            correlationId,
          },
        });
        return { planId, cancelled: standing.length, transactionIds: ids };
      },
      // Up to 120 installments.
      { timeout: 60_000 },
    );
  }

  /** Cancela dentro de uma transação existente. Guarda revisão e auditoria; não apaga nada. */
  async cancelInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    existing: Prisma.TransactionGetPayload<{ include: { postings: true } }>,
    reason: string,
    actorId?: string,
    correlationId?: string,
    /** When given, the statement to recalculate is added here instead of being recalculated now. */
    deferredStatements?: Set<string>,
  ) {
    const id = existing.id;
    if (existing.status === 'CANCELLED') {
      throw new BadRequestException({ messageCode: 'TRANSACTION_ALREADY_CANCELLED' });
    }
    const activeReversals = await tx.transaction.count({
      where: { householdId, reversalOfId: id, status: { not: 'CANCELLED' } },
    });
    if (activeReversals > 0) {
      throw new BadRequestException({ messageCode: 'TRANSACTION_PURCHASE_HAS_REFUNDS' });
    }
    await releaseLinksForCancellation(tx, householdId, id, reason, actorId);
    const revisionCount = await tx.transactionRevision.count({ where: { transactionId: id } });

    await tx.transactionRevision.create({
      data: {
        id: newId(),
        transactionId: id,
        revision: revisionCount + 1,
        previousState: snapshotOf(existing),
        reason,
        actorType: actorTypeOf(actorId),
        actorId,
      },
    });

    const updated = await tx.transaction.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    // Uma parcela cuja transação foi cancelada deixa de ser um compromisso: sem
    // isto continuava «faturada» e aparecia nos compromissos do dashboard.
    if (existing.installmentId) {
      await tx.installment.update({ where: { id: existing.installmentId }, data: { status: 'CANCELLED' } });
    }

    await closeDebitAlerts(tx, householdId, id);
    await releaseCharge(tx, householdId, id);
    // Cancelling money returned (a credit or a reversal) or a debit may leave a
    // decision about a bill without the money it was about.
    const credited = await tx.refundLink.findMany({
      where: { householdId, creditTransactionId: id },
      select: { expenseTransactionId: true },
    });
    await revokeStaleAdjustments(
      tx,
      householdId,
      { transactionIds: [id, ...(existing.reversalOfId ? [existing.reversalOfId] : []), ...credited.map((l) => l.expenseTransactionId)] },
      actorId,
    );

    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action: 'transaction.cancelled',
        entityType: 'Transaction',
        entityId: id,
        reason,
        changedFields: ['status'],
        changes: auditChanges(existing, { status: 'CANCELLED' }, ['status']),
        correlationId,
      },
    });

    if (existing.cardStatementId) {
      if (deferredStatements) deferredStatements.add(existing.cardStatementId);
      else await this.cards.recalculateStatement(existing.cardStatementId, tx);
    }

    return updated;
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

  /** O movimento tem de ser na moeda da conta onde é lançado (nunca uma moeda diferente em silêncio). */
  private async assertAccountCurrency(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    currency: string,
  ): Promise<void> {
    const account = await tx.financialAccount.findFirst({
      where: { id: accountId, householdId },
      select: { currency: true },
    });
    if (!account) throw new NotFoundException({ messageCode: 'TRANSACTION_ACCOUNT_NOT_FOUND' });
    if (account.currency.toUpperCase() !== currency.toUpperCase()) {
      throw new BadRequestException({
        messageCode: 'TRANSACTION_MOVEMENT_CURRENCY_NOT_ACCOUNT_CURRENCY',
        messageParams: { currency: currency.toUpperCase(), accountCurrency: account.currency },
      });
    }
  }

  /** Despesas só aceitam categorias de despesa; receitas, categorias de receita. */
  private async assertCategoryType(
    tx: Prisma.TransactionClient,
    householdId: string,
    categoryId: string,
    type: 'EXPENSE' | 'INCOME',
  ): Promise<void> {
    const category = await tx.category.findFirst({
      where: { id: categoryId, householdId },
      select: { type: true, isArchived: true },
    });
    if (!category) throw new NotFoundException({ messageCode: 'TRANSACTION_CATEGORY_NOT_FOUND' });
    if (category.isArchived) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ARCHIVED' });
    if (category.type !== type) {
      throw new BadRequestException(
        type === 'EXPENSE'
          ? { messageCode: 'TRANSACTION_CATEGORY_EXPENSE_TYPE_MISMATCH' }
          : { messageCode: 'TRANSACTION_CATEGORY_INCOME_TYPE_MISMATCH' },
      );
    }
  }

  private async upsertMerchant(tx: Prisma.TransactionClient, householdId: string, name: string): Promise<string> {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
    // ON CONFLICT DO NOTHING, then read: a concurrent writer of the same new name
    // makes this one wait and reuse its row instead of failing on the unique index.
    await tx.merchant.createMany({
      data: [{ id: newId(), householdId, name: name.trim(), normalizedName: normalized }],
      skipDuplicates: true,
    });
    const merchant = await tx.merchant.findUniqueOrThrow({
      where: { householdId_normalizedName: { householdId, normalizedName: normalized } },
      select: { id: true },
    });
    return merchant.id;
  }

  // -------------------------------------------------------------------------
  // Classificação
  // -------------------------------------------------------------------------

  /**
   * Muda a categoria de UMA despesa/receita, por ação explícita do utilizador.
   * Não toca em montantes, datas nem contas, e fica registada em auditoria com a
   * categoria anterior e a nova. Nunca é aplicada em massa nem retroativamente.
   */
  async recategorize(
    householdId: string,
    transactionId: string,
    categoryId: string,
    actorId?: string,
  ): Promise<{ id: string; categoryId: string; changed: boolean }> {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: {
        id: true,
        kind: true,
        status: true,
        postings: { select: { id: true, categoryId: true } },
      },
    });
    if (!transaction) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
    if (transaction.kind !== 'EXPENSE' && transaction.kind !== 'INCOME') {
      throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ONLY_EXPENSE_INCOME' });
    }
    // A cancelled movement is history: its category is not changed after the fact (FIN-04).
    if (transaction.status === 'CANCELLED') {
      throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_CANCELLED' });
    }
    const posting = transaction.postings.find((p) => p.categoryId !== null);
    if (!posting) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ENTRY_MISSING' });

    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { id: true, name: true, type: true, isArchived: true },
    });
    if (!category) throw new NotFoundException({ messageCode: 'TRANSACTION_CATEGORY_NOT_FOUND' });
    if (category.isArchived) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ARCHIVED' });
    if (category.type !== transaction.kind) {
      throw new BadRequestException(
        transaction.kind === 'EXPENSE'
          ? { messageCode: 'TRANSACTION_CATEGORY_EXPENSE_TYPE_MISMATCH' }
          : { messageCode: 'TRANSACTION_CATEGORY_INCOME_TYPE_MISMATCH' },
      );
    }
    const changed = await this.prisma.$transaction(async (tx) => {
      // Same row lock as a refund: a purchase and its refunds stay in one category.
      // The status is read with the lock: a cancel may have run since the check above (FIN-017).
      const [current] = await tx.$queryRaw<
        Array<{ status: string }>
      >`SELECT status FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      if (current?.status === 'CANCELLED') throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_CANCELLED' });
      // The previous category is read after the lock (CON-012, ADR-0027): a change
      // that ran first is what this one replaces and what its audit event says.
      const previous = await tx.posting.findUniqueOrThrow({
        where: { id: posting.id },
        select: { categoryId: true, category: { select: { name: true } } },
      });
      if (previous.categoryId === category.id) return false;
      const linked = await tx.transaction.count({
        where: {
          householdId,
          OR: [
            { id: transactionId, reversalOfId: { not: null } },
            { reversalOfId: transactionId, status: { not: 'CANCELLED' } },
          ],
        },
      });
      if (linked > 0) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_LOCKED_REFUND' });
      }
      // A revision keeps the category it replaces, as cancellation does, so the history is rebuildable.
      const revisionCount = await tx.transactionRevision.count({ where: { transactionId } });
      await tx.transactionRevision.create({
        data: {
          id: newId(),
          transactionId,
          revision: revisionCount + 1,
          previousState: { postingId: posting.id, categoryId: previous.categoryId },
          reason: 'recategorized',
          actorType: actorTypeOf(actorId),
          actorId,
        },
      });
      await tx.posting.update({ where: { id: posting.id }, data: { categoryId: category.id } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.recategorized',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['categoryId'],
          changes: auditChanges({ categoryId: previous.categoryId }, { categoryId: category.id }, ['categoryId']),
          // Identifiers first, so the event still says which categories it meant after a rename.
          reason: `Categoria: ${previous.categoryId ?? '—'} (${previous.category?.name ?? '—'}) → ${category.id} (${category.name})`,
        },
      });
      return true;
    });
    return { id: transactionId, categoryId, changed };
  }

  /** Who answers for this expense. Descriptive only: no amount, date or account changes. */
  async setResponsible(householdId: string, transactionId: string, personId: string | null, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const found = await tx.transaction.findFirst({
        where: { id: transactionId, householdId },
        select: { responsiblePersonId: true },
      });
      if (!found) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
      if (personId) await assertPerson(tx, householdId, personId, found.responsiblePersonId);
      if (found.responsiblePersonId === personId) return { id: transactionId, changed: false };
      await tx.transaction.update({ where: { id: transactionId }, data: { responsiblePersonId: personId } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.responsible_changed',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['responsiblePersonId'],
          changes: auditChanges(found, { responsiblePersonId: personId }, ['responsiblePersonId']),
          reason: `responsiblePersonId: ${found.responsiblePersonId ?? '—'} → ${personId ?? '—'}`,
        },
      });
      return { id: transactionId, changed: true };
    });
  }

  /**
   * Propõe uma regra de categorização a partir de uma transação já categorizada.
   * Só calcula a proposta: criar a regra exige confirmação humana
   * (POST /finance/categorization/rules) e nunca altera transações existentes.
   */
  async proposeRule(householdId: string, transactionId: string) {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: {
        id: true,
        kind: true,
        description: true,
        postings: { select: { categoryId: true } },
      },
    });
    if (!transaction) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
    const categoryId = transaction.postings.find((p) => p.categoryId !== null)?.categoryId ?? null;
    const pattern = proposePattern(transaction.description);
    if (!categoryId || !pattern) return { proposal: null };

    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId, isActive: true },
      orderBy: RULE_ORDER,
      select: { id: true, name: true, matchType: true, pattern: true, categoryId: true },
    });
    const covering = firstMatchingRule(rules, transaction.description);
    if (covering && covering.categoryId === categoryId) {
      return { proposal: null, alreadyCoveredBy: { id: covering.id, name: covering.name } };
    }

    const rule = { matchType: 'STARTS_WITH', pattern };
    // Análise para uma sugestão, não uma listagem: conta só os movimentos mais
    // recentes. `truncated` diz que o número é um mínimo (nada é alterado aqui).
    const recent = await this.prisma.transaction.findMany({
      where: { householdId, kind: transaction.kind, status: { not: 'CANCELLED' }, id: { not: transactionId } },
      orderBy: { date: 'desc' },
      take: SIMILAR_ANALYSIS_LIMIT + 1,
      select: { description: true },
    });
    const scanned = recent.slice(0, SIMILAR_ANALYSIS_LIMIT);
    const similarCount = scanned.filter((t) => matchesRule(rule, t.description)).length;
    return {
      proposal: {
        matchType: 'STARTS_WITH',
        pattern,
        categoryId,
        similarCount,
        truncated: recent.length > SIMILAR_ANALYSIS_LIMIT,
        conflictsWith: covering ? { id: covering.id, name: covering.name } : null,
      },
    };
  }

  /**
   * Dois pedidos com a mesma chave em simultâneo: o segundo perde na restrição única
   * (P2002 em idempotencyKey). Nesse caso repete-se o replay normal, com a mesma
   * verificação de conflito, e devolve-se a transação que o primeiro gravou.
   */
  private async replayOnKeyRace<T>(attempt: () => Promise<T>, replay: () => Promise<T | null>): Promise<T> {
    try {
      return await attempt();
    } catch (error) {
      const raced =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        JSON.stringify(error.meta?.target ?? '').includes('idempotencyKey');
      if (!raced) throw error;
      const existing = await replay();
      if (existing) return existing;
      throw error;
    }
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
