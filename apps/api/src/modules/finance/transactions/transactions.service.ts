import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { RefundsService } from '../refunds/refunds.service';
import { newId } from '../../../shared/id';
import { requestDigest } from '../ledger/request-digest';
import { carryImportedLines } from '../imports/imported-lines';
import { assertAccountCurrency, assertCategoryType, replayOnKeyRace, upsertMerchant } from './movement-writes';
import { Transfers } from './transfers';
import { findIdempotentTransaction } from './idempotent-movement';
import { CardRefunds } from './card-refunds';
import { CardStatementPayments } from './card-statement-payments';
import { TransactionCancellation } from './transaction-cancellation';
import { InstallmentPurchases } from './installment-purchases';
import { TransactionClassification } from './transaction-classification';
import { TransactionQueries } from './transaction-queries';
import { negate, toMoneyString, toDecimal } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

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

/**
 * The names of the fields of a correction that differ from the movement it replaces. A field with the
 * same value is not a change, even when the correction sends it. Merchant names are not compared (the
 * movement stores only the merchant id), so a sent merchant name counts as a change.
 */
export function changedExpenseFields(
  existing: Prisma.TransactionGetPayload<{ include: { postings: true } }>,
  expense: ExpenseInput,
): string[] {
  const payingLine = existing.postings.find((p) => p.accountId);
  const categoryLine = existing.postings.find((p) => p.categoryId);
  const changed: string[] = [];
  const differs = (field: string, isDifferent: boolean) => {
    if (isDifferent) changed.push(field);
  };
  if (expense.accountId !== undefined) differs('accountId', expense.accountId !== payingLine?.accountId);
  if (expense.cardId) differs('cardId', true);
  if (expense.categoryId !== undefined) differs('categoryId', expense.categoryId !== categoryLine?.categoryId);
  if (expense.amount !== undefined) {
    differs('amount', !payingLine || !payingLine.amount.abs().equals(new Prisma.Decimal(expense.amount)));
  }
  if (expense.currency !== undefined) differs('currency', expense.currency !== payingLine?.currency);
  if (expense.date !== undefined) differs('date', expense.date.getTime() !== existing.date.getTime());
  if (expense.description !== undefined) differs('description', expense.description !== existing.description);
  if (expense.notes !== undefined) differs('notes', (expense.notes ?? '') !== (existing.notes ?? ''));
  if (expense.merchantName !== undefined) differs('merchantName', true);
  if (expense.tags !== undefined) differs('tags', [...expense.tags].sort().join('|') !== [...existing.tags].sort().join('|'));
  if (expense.originalAmount !== undefined) {
    differs('originalAmount', !existing.originalAmount || !existing.originalAmount.equals(new Prisma.Decimal(expense.originalAmount)));
  }
  if (expense.originalCurrency !== undefined) differs('originalCurrency', expense.originalCurrency !== existing.originalCurrency);
  if (expense.idempotencyKey !== undefined) differs('idempotencyKey', true);
  return changed;
}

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
 *
 * Esta classe é a entrada única do módulo: regista despesas, receitas, correções e
 * cancelamentos e delega o resto nas classes ao lado (FIN-031).
 */
@Injectable()
export class TransactionsService {
  private readonly queries: TransactionQueries;
  private readonly classification: TransactionClassification;
  private readonly installments: InstallmentPurchases;
  private readonly cancellation: TransactionCancellation;
  private readonly statementPayments: CardStatementPayments;
  private readonly cardRefunds: CardRefunds;
  private readonly transfers: Transfers;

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
    this.cardRefunds = new CardRefunds(prisma, ledger, cards, refunds);
    this.transfers = new Transfers(prisma, ledger, cards);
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
      findIdempotentTransaction(
        this.prisma,
        householdId,
        input.idempotencyKey,
        'EXPENSE',
        input.date,
        expectedAccountLines,
        input.categoryId,
        original,
        digest,
        { description: input.description, notes: input.notes },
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
      findIdempotentTransaction(
        this.prisma,
        householdId,
        input.idempotencyKey,
        'INCOME',
        input.date,
        expectedAccountLines,
        input.categoryId,
        null,
        digest,
        {
          description: input.description,
          notes: input.notes,
        },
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

  recordCardRefund(...args: Parameters<CardRefunds['recordCardRefund']>) {
    return this.cardRefunds.recordCardRefund(...args);
  }

  // -------------------------------------------------------------------------
  // Transferência entre contas próprias
  // -------------------------------------------------------------------------

  createTransfer(...args: Parameters<Transfers['createTransfer']>) {
    return this.transfers.createTransfer(...args);
  }

  createTransferInTx(...args: Parameters<Transfers['createTransferInTx']>) {
    return this.transfers.createTransferInTx(...args);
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
      if (existing.status === 'CANCELLED') await this.assertNotAlreadyCorrected(tx, householdId, id);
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
          // Names of the fields that differ from the cancelled movement, never their values (invariant I6).
          // Senior review 01b FIN-109: a field sent with its old value did not change.
          changedFields: changedExpenseFields(existing, expense),
          changes: correctionChanges(existing, expense),
          correlationId,
        },
      });
      return { id: created.id, cancelledId: id, correlationId };
    });
  }

  /**
   * Senior review 01b FIN-113: a repeated correction after a lost response found the original already
   * cancelled and answered «not supported», which hid that the correction had been applied. The cancellation
   * and the replacement share a correlation id, so the replacement is named instead.
   */
  private async assertNotAlreadyCorrected(tx: Prisma.TransactionClient, householdId: string, id: string) {
    const cancellation = await tx.auditEvent.findFirst({
      where: { householdId, entityType: 'Transaction', entityId: id, action: 'transaction.cancelled', correlationId: { not: null } },
      select: { correlationId: true },
    });
    if (!cancellation?.correlationId) return;
    const replacement = await tx.auditEvent.findFirst({
      where: { householdId, entityType: 'Transaction', action: 'transaction.corrected', correlationId: cancellation.correlationId },
      select: { entityId: true },
    });
    if (replacement) {
      throw new ConflictException({ messageCode: 'TRANSACTION_ALREADY_CORRECTED', messageParams: { replacementId: replacement.entityId } });
    }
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
}
