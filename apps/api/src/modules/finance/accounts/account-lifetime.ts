import type { Prisma } from '@prisma/client';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/**
 * The last day each closed account of a household existed (financial audit, FIN-011). There is no
 * closing date in the schema: it is the date of its last movement or, without any, the day the
 * account was last changed. The account counts in the months up to that day's month, not after.
 */
export async function closedAccountEnds(db: Prisma.TransactionClient, householdId: string): Promise<Map<string, Date>> {
  const closed = await db.financialAccount.findMany({
    where: { householdId, status: 'CLOSED' },
    select: { id: true, updatedAt: true },
  });
  const ends = await Promise.all(
    closed.map(async (account) => {
      const last = await db.posting.findFirst({
        where: { accountId: account.id, transaction: { householdId, status: COUNTED_STATUS } },
        orderBy: { transaction: { date: 'desc' } },
        select: { transaction: { select: { date: true } } },
      });
      return [account.id, last?.transaction.date ?? account.updatedAt] as const;
    }),
  );
  return new Map(ends);
}

/** The closed accounts that no longer existed in the month starting on `monthStart`. */
export function goneBy(ends: ReadonlyMap<string, Date>, monthStart: Date): string[] {
  return [...ends].filter(([, end]) => end.getTime() < monthStart.getTime()).map(([id]) => id);
}
