import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { RefundsService } from '../refunds/refunds.service';
import { expenseAmounts, AMOUNTS_SELECT } from '../refunds/refund-amounts';
import { requestDigest, sameRequest } from '../ledger/request-digest';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { add, negate, subtract, toMoneyString } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { assertCategoryType } from './movement-writes';

/** Money returned to a credit card, recorded from the card itself (decision C5-A). */
export class CardRefunds {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
    private readonly refunds: RefundsService,
  ) {}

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
        await assertCategoryType(tx, householdId, input.categoryId, 'INCOME');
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
}
