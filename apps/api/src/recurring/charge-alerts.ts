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
 *
 * The caller holds the lock of the movement (ADR-0027). The link is read here,
 * under that lock: a caller may hold a copy of the movement read before it, and
 * a match made in between would be missed (CON-015).
 */
export async function releaseCharge(
  tx: Prisma.TransactionClient,
  householdId: string,
  transactionId: string,
): Promise<void> {
  const current = await tx.transaction.findFirst({
    where: { id: transactionId, householdId },
    select: { expectedChargeId: true },
  });
  if (!current?.expectedChargeId) return;
  await tx.transaction.update({ where: { id: transactionId }, data: { expectedChargeId: null } });
  await tx.expectedCharge.updateMany({
    where: { id: current.expectedChargeId, status: 'MATCHED', rule: { householdId } },
    data: { status: 'EXPECTED' },
  });
  await close(tx, householdId, {
    subjectType: 'Transaction',
    subjectId: transactionId,
    discrepancy: { detectedByRule: 'expected-vs-actual-variance' },
  });
}
