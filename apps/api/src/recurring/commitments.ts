import type { Prisma } from '@prisma/client';
import { billStanding } from '../contracts/bill-settlement';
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
 * paused, which is still owed (D10). Reads only, so the answer is the same
 * before and after the checks run.
 */
export async function committedCharges(
  db: Prisma.TransactionClient,
  householdId: string,
  period: { from: Date; to: Date; today: Date },
): Promise<Commitment[]> {
  const { schedules, replacedBy } = await loadSchedules(db, householdId, period);
  return schedules.flatMap(({ rule, charges }) =>
    [...charges].flatMap(([date, charge]): Commitment[] => {
      const { categoryId } = rule;
      if (!categoryId || charge.dueDate < period.from || charge.dueDate > period.to) return [];
      if (charge.status !== 'EXPECTED' && charge.status !== 'MISSING') return [];

      const bill = replacedBy.get(chargeKey(rule.id, date));
      if (bill) {
        const { outstanding } = billStanding(bill, bill.payments.map((p) => p.transaction), bill.adjustments);
        return [{ categoryId, currency: bill.currency, amount: outstanding }];
      }
      if (charge.status !== 'EXPECTED' || (!rule.isActive && charge.dueDate > period.today)) return [];
      const amount = charge.expectedAmount ?? rule.expectedAmount;
      return amount ? [{ categoryId, currency: charge.currency, amount: amount.toString() }] : [];
    }),
  );
}
