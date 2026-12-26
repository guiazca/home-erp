import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { CardsService } from '../cards/cards.service';
import { releaseLinksForCancellation } from '../refunds/refund-guards';
import { closeDebitAlerts } from '../contracts/debit-alerts';
import { releaseCharge } from '../recurring/charge-alerts';
import { revokeStaleAdjustments } from '../contracts/bill-settlement';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import type { Viewer } from '../../../platform/visibility/holder-visibility';
import { actorTypeOf } from '../../../shared/audit-actor';
import { newId } from '../../../shared/id';
import { snapshotOf } from './transaction-snapshot';
import { TransactionQueries } from './transaction-queries';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** Voiding movements. Nothing is ever deleted: invariant I8. */
export class TransactionCancellation {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cards: CardsService,
    private readonly queries: TransactionQueries,
  ) {}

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
    await this.queries.assertAccountsVisible(householdId, [found.card?.accountId], viewer);

    const correlationId = newId();
    return this.prisma.$transaction(
      async (tx) => {
        // The movements first, then the card: the order of a single cancellation.
        await tx.$queryRaw`
          SELECT t.id FROM finance.transactions t JOIN finance.installments i ON i.id = t."installmentId"
          WHERE i."planId" = ${planId}::uuid AND t."householdId" = ${householdId}::uuid
          ORDER BY t.id FOR UPDATE OF t`;
        const standing = await tx.transaction.findMany({
          where: { householdId, installment: { planId }, status: COUNTED_STATUS },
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
            .findFirst({ where: { householdId, reversalOfId: { in: ids }, status: COUNTED_STATUS }, select: { reversalOfId: true } })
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
      where: { householdId, reversalOfId: id, status: COUNTED_STATUS },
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
}
