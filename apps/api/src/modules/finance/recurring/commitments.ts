import type { Prisma } from '@prisma/client';
import { ACTIVE_ADJUSTMENTS, activePayments, billStanding } from '../contracts/bill-settlement';
import { toDecimal } from '../../../shared/money';
import { chargeKey, loadSchedules } from './bill-substitution';

export interface Commitment {
  categoryId: string;
  currency: string;
  amount: string;
}

/**
 * What is promised and not yet paid among the charges due in [from, to].
 *
 * A charge that a contract bill stands for counts what the bill still asks for
 * (nothing once paid), as the calendar does. Otherwise only an expected charge
 * counts, at its own amount: of an active rule, or already due when the rule was
 * paused, which is still owed (D10). Reads only: for a billed charge the answer
 * is the same before and after the checks run. A charge without a bill stops
 * counting once the checks report it as missing.
 */
export async function committedCharges(
  db: Prisma.TransactionClient,
  householdId: string,
  period: { from: Date; to: Date; today: Date },
  hidden: readonly string[],
): Promise<Commitment[]> {
  const { schedules: allSchedules, replacedBy } = await loadSchedules(db, householdId, period);
  // Obligations paid from an account the viewer cannot see are left out (ADR-0050).
  const schedules = allSchedules.filter((s) => !s.rule.accountId || !hidden.includes(s.rule.accountId));
  const due = schedules.flatMap(({ rule, charges }) =>
    [...charges].flatMap(([date, charge]) => {
      const { categoryId } = rule;
      if (!categoryId || charge.dueDate < period.from || charge.dueDate > period.to) return [];
      if (charge.status !== 'EXPECTED' && charge.status !== 'MISSING') return [];
      return [{ rule, categoryId, charge, billId: replacedBy.get(chargeKey(rule.id, date))?.id }];
    }),
  );
  const billIds = due.flatMap((d) => (d.billId ? [d.billId] : []));
  const bills = new Map(
    (billIds.length
      ? await db.bill.findMany({
          where: { householdId, id: { in: billIds } },
          include: { payments: activePayments(householdId), adjustments: ACTIVE_ADJUSTMENTS },
        })
      : []
    ).map((b) => [b.id, b]),
  );

  return due.flatMap(({ rule, categoryId, charge, billId }): Commitment[] => {
    const bill = billId ? bills.get(billId) : undefined;
    if (bill) {
      const { outstanding } = billStanding(
        bill,
        bill.payments.map((p) => p.transaction),
        bill.adjustments,
      );
      // Nothing once paid (see the header): a fully paid bill leaves no line behind.
      return toDecimal(outstanding).greaterThan(0) ? [{ categoryId, currency: bill.currency, amount: outstanding }] : [];
    }
    if (charge.status !== 'EXPECTED' || (!rule.isActive && charge.dueDate > period.today)) return [];
    const amount = charge.expectedAmount ?? rule.expectedAmount;
    return amount ? [{ categoryId, currency: charge.currency, amount: amount.toString() }] : [];
  });
}
