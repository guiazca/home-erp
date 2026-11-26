import type { Prisma } from '@prisma/client';
import { AUTO_RESOLUTION } from '../contracts/debit-alerts';

/** Closes the alerts about a charge or a payment that no longer says anything true. */
async function close(tx: Prisma.TransactionClient, householdId: string, where: Prisma.ReviewItemWhereInput, resolution = AUTO_RESOLUTION) {
  await tx.reviewItem.updateMany({
    where: { ...where, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
    data: { status: 'RESOLVED', resolvedAt: new Date(), resolution },
  });
}

/** A charge that was reported as missing has been paid, or will not arrive. */
export function closeMissingAlert(tx: Prisma.TransactionClient, householdId: string, chargeId: string, resolution?: string) {
  return close(tx, householdId, { subjectType: 'ExpectedCharge', subjectId: chargeId }, resolution);
}

/**
 * A cancelled payment no longer settles its charge: the charge is expected
 * again (and can be reported missing), and what was said about the amount goes.
 */
export async function releaseCharge(
  tx: Prisma.TransactionClient,
  householdId: string,
  transaction: { id: string; expectedChargeId: string | null },
): Promise<void> {
  if (!transaction.expectedChargeId) return;
  await tx.transaction.update({ where: { id: transaction.id }, data: { expectedChargeId: null } });
  await tx.expectedCharge.updateMany({
    where: { id: transaction.expectedChargeId, status: 'MATCHED', rule: { householdId } },
    data: { status: 'EXPECTED' },
  });
  await close(tx, householdId, {
    subjectType: 'Transaction',
    subjectId: transaction.id,
    discrepancy: { detectedByRule: 'expected-vs-actual-variance' },
  });
}
