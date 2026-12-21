import type { Prisma } from '@prisma/client';
import { AUDIT_RULE } from './three-level-audit';

/**
 * Value written in `resolution` when the system closes an alert itself. A stable code
 * (its interface text is `CONTRACT_AUTO_RESOLUTION` in the catalog), so changing that
 * text never changes what is stored.
 */
export const AUTO_RESOLUTION = 'CONTRACT_AUTO_RESOLUTION';

/**
 * Stored value, not interface text: the sentence written into `resolution` by the
 * closings made before `AUTO_RESOLUTION`, already in the database. Never translate or
 * edit it: reopening compares against it. Remove it only after a data migration.
 */
const HISTORICAL_AUTO_RESOLUTION = 'Fechado automaticamente: a divergência deixou de se aplicar.';

const AUTO_RESOLUTIONS: ReadonlySet<string> = new Set([AUTO_RESOLUTION, HISTORICAL_AUTO_RESOLUTION]);

/** True when a resolved alert was closed by the system, so it may be reopened. */
export function isAutoResolution(resolution: string | null): boolean {
  return resolution !== null && AUTO_RESOLUTIONS.has(resolution);
}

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
