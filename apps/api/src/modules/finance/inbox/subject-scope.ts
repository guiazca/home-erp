import type { PrismaService } from '../../../platform/prisma/prisma.service';

export interface SubjectRef {
  subjectType: string | null;
  subjectId: string | null;
}

/**
 * Which of the subjects named by these alerts really belong to the household.
 *
 * An alert row stores a polymorphic reference (`subjectType`, `subjectId`) with no
 * foreign key, so nothing in the database stops it naming another household's record.
 * Only the subjects that pass this check may be shown to the household. Unknown
 * subject types are not verified, so they are never shown (fail closed).
 *
 * Returns the set of `type:id` keys that belong to the household. One query per type.
 */
export async function ownSubjectKeys(prisma: PrismaService, householdId: string, refs: SubjectRef[]): Promise<Set<string>> {
  const idsOf = (type: string) => [...new Set(refs.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId!))];
  const ids = {
    Bill: idsOf('Bill'),
    Transaction: idsOf('Transaction'),
    ExpectedCharge: idsOf('ExpectedCharge'),
    FinancialAccount: idsOf('FinancialAccount'),
  };

  const [bills, transactions, charges, accounts] = await Promise.all([
    ids.Bill.length ? prisma.bill.findMany({ where: { id: { in: ids.Bill }, householdId }, select: { id: true } }) : [],
    ids.Transaction.length
      ? prisma.transaction.findMany({ where: { id: { in: ids.Transaction }, householdId }, select: { id: true } })
      : [],
    // Expected charges have no household column: they belong to the household through their rule.
    ids.ExpectedCharge.length
      ? prisma.expectedCharge.findMany({ where: { id: { in: ids.ExpectedCharge }, rule: { householdId } }, select: { id: true } })
      : [],
    ids.FinancialAccount.length
      ? prisma.financialAccount.findMany({ where: { id: { in: ids.FinancialAccount }, householdId }, select: { id: true } })
      : [],
  ]);

  const own = new Set<string>();
  for (const [type, rows] of [
    ['Bill', bills],
    ['Transaction', transactions],
    ['ExpectedCharge', charges],
    ['FinancialAccount', accounts],
  ] as const) {
    for (const row of rows) own.add(`${type}:${row.id}`);
  }
  return own;
}

/** The subject to show for an alert: its reference only if the household owns it. */
export function visibleSubject(ref: SubjectRef, own: Set<string>): { type: string; id: string | null } | null {
  if (!ref.subjectType) return null;
  if (ref.subjectId === null) return { type: ref.subjectType, id: null };
  return own.has(`${ref.subjectType}:${ref.subjectId}`) ? { type: ref.subjectType, id: ref.subjectId } : null;
}
