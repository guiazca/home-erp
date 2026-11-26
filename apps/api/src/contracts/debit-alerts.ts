import type { Prisma } from '@prisma/client';
import { AUDIT_RULE } from './three-level-audit';

/** Marks alerts the system closed itself, so that it may reopen them. */
export const AUTO_RESOLUTION = 'Fechado automaticamente: a divergência deixou de se aplicar.';

/**
 * Closes the "contract × debit without a bill" alerts of one transaction, once it
 * is cancelled or gets a bill. Without this they could never be audited again.
 */
export async function closeDebitAlerts(
  tx: Prisma.TransactionClient,
  householdId: string,
  transactionId: string,
): Promise<void> {
  const open = await tx.reviewItem.findMany({
    where: {
      householdId,
      subjectType: 'Transaction',
      subjectId: transactionId,
      status: { in: ['OPEN', 'SNOOZED'] },
      discrepancy: { detectedByRule: AUDIT_RULE },
    },
    select: { id: true },
  });
  if (open.length === 0) return;
  await tx.reviewItem.updateMany({
    where: { id: { in: open.map((i) => i.id) }, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
    data: { status: 'RESOLVED', resolvedAt: new Date(), resolution: AUTO_RESOLUTION },
  });
}
