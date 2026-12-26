import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { statementOutstanding } from '../cards/statement-math';
import { requestDigest, sameRequest } from '../ledger/request-digest';
import { auditStamp } from '../../../platform/audit/audit-event';
import type { Viewer } from '../../../platform/visibility/holder-visibility';
import { actorTypeOf } from '../../../shared/audit-actor';
import { formatIso } from '../../../shared/dates';
import { textOrCode } from '../../../shared/error-catalog';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { newId } from '../../../shared/id';
import { negate, moneyText } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { assertAccountCurrency } from './movement-writes';
import { TransactionCancellation } from './transaction-cancellation';
import { TransactionQueries } from './transaction-queries';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** Same window the import uses to match a bank line with a recorded movement (five days each side). */
const BANK_MATCH_WINDOW_MS = 5 * 86_400_000;

/** Paying a card statement: it settles debt, it is never an expense. */
export class CardStatementPayments {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
    private readonly cancellation: TransactionCancellation,
    private readonly queries: TransactionQueries,
  ) {}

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
    input: Parameters<CardStatementPayments['payCardStatement']>[1],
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
    await assertAccountCurrency(tx, householdId, input.fromAccountId, card.currency);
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
    const statementId = target?.id ?? (await this.cards.resolveLastClosedStatement(householdId, input.cardId, input.date, tx));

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
      await this.cancellation.cancelInTx(
        tx,
        householdId,
        expense,
        textOrCode('TRANSACTION_CANCEL_CARD_PAYMENT_REASON', { card: card.name }),
        actorId,
      );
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
          status: COUNTED_STATUS,
          date: { gte: new Date(date.getTime() - BANK_MATCH_WINDOW_MS), lte: new Date(date.getTime() + BANK_MATCH_WINDOW_MS) },
        },
      },
      select: { transaction: { select: { id: true, date: true, description: true, importedRecordId: true } } },
    });
  }

  /** What the payment form shows before it is sent: the same candidates the write checks. */
  async cardPaymentCandidates(householdId: string, viewer: Viewer, input: { fromAccountId: string; amount: string; date: Date }) {
    await this.queries.assertAccountsVisible(householdId, [input.fromAccountId], viewer);
    const rows = await this.bankExpensesFor(this.prisma, householdId, input.fromAccountId, input.amount, input.date);
    return rows.map(({ transaction: t }) => ({
      id: t.id,
      date: formatIso(t.date),
      description: t.description,
    }));
  }
}
