import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { requestDigest, sameRequest } from '../ledger/request-digest';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { newId } from '../../../shared/id';
import { installmentCycles } from '../../../shared/dates';
import { negate, splitIntoInstallments, minorUnits, toDecimal } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { assertCategoryType, upsertMerchant } from './movement-writes';

/** A card purchase paid in installments: one plan, one movement per installment. */
export class InstallmentPurchases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
  ) {}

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
    input: Parameters<InstallmentPurchases['createInstallmentPurchase']>[1],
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
      await assertCategoryType(tx, householdId, input.categoryId, 'EXPENSE');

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
      const merchantId = input.merchantName ? await upsertMerchant(tx, householdId, input.merchantName) : undefined;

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
}
