import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { moneyDigits } from '../../../shared/money';
import { textOrCode } from '../../../shared/error-catalog';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

/**
 * Called by whatever cancels a transaction, inside its database transaction and
 * after it locked the row (the same lock linking takes).
 *
 * An expense with refunds cannot be cancelled: the person unlinks first. A
 * cancelled credit never existed, so its links are undone, each one audited.
 */
export async function releaseLinksForCancellation(
  tx: Prisma.TransactionClient,
  householdId: string,
  transactionId: string,
  reason: string,
  actorId?: string,
): Promise<void> {
  const asExpense = await tx.refundLink.count({
    where: { householdId, expenseTransactionId: transactionId, unlinkedAt: null },
  });
  if (asExpense > 0) {
    throw new BadRequestException({ messageCode: 'REFUND_EXPENSE_HAS_LINKS' });
  }
  const given = await tx.refundLink.findMany({
    where: { householdId, creditTransactionId: transactionId, unlinkedAt: null },
    select: { id: true, expenseTransactionId: true, amount: true, currency: true },
  });
  for (const link of given) {
    await tx.refundLink.update({
      where: { id: link.id },
      data: { unlinkedAt: new Date(), unlinkedByUserId: actorId, unlinkReason: textOrCode('REFUND_AUDIT_CREDIT_VOIDED', { reason }) },
    });
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action: 'refund.unlinked',
        entityType: 'RefundLink',
        entityId: link.id,
        reason: textOrCode('REFUND_AUDIT_CREDIT_VOIDED_DETAIL', {
          reason,
          creditId: transactionId,
          expenseId: link.expenseTransactionId,
          amount: moneyDigits(link.amount.toString(), link.currency),
          currency: link.currency,
        }),
        changedFields: ['unlinkedAt'],
      },
    });
  }
}

/** Active links in which any of these transactions takes part, on either side. */
export function countActiveLinks(db: Prisma.TransactionClient, householdId: string, transactionIds: string[]): Promise<number> {
  return db.refundLink.count({
    where: {
      householdId,
      unlinkedAt: null,
      OR: [{ creditTransactionId: { in: transactionIds } }, { expenseTransactionId: { in: transactionIds } }],
    },
  });
}
