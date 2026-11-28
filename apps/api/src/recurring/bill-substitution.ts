import type { Prisma } from '@prisma/client';
import { ACTIVE_ADJUSTMENTS, activePayments } from '../contracts/bill-settlement';
import { occurrences, type Repeat } from '../calendar/occurrences';
import { addDays, formatIso } from '../shared/dates';
import { samePeriod } from './due-dates';

/**
 * Which expected charge each contract bill stands for. The only rule: the
 * calendar (and so the dashboard), the budget and the missing-charge alerts all
 * ask here, so a bill never counts in one and not in another (DOM-004).
 */

/** A bill this close to an expected charge of its contract is that charge. */
const MIN_SUPERSEDE_DAYS = 10;
/**
 * How far around the dates asked about bills are read: twice the widest reach of
 * a bill (60 days of tolerance), so the answer does not depend on the window.
 */
const BILL_REACH_DAYS = 124;
/** Charges those bills could take instead. */
const CANDIDATE_REACH_DAYS = BILL_REACH_DAYS + 62;
/** Longer than half of a period of any weekly rule, and than the rest of a month. */
const PERIOD_MARGIN_DAYS = 31;

const scheduleInclude = (from: Date, to: Date) => ({
  account: { select: { kind: true, holderPersonId: true } },
  category: { select: { type: true } },
  charges: {
    where: { dueDate: { gte: from, lte: to } },
    include: { transaction: { select: { status: true } } },
  },
}) satisfies Prisma.RecurringRuleInclude;

const billInclude = (householdId: string) => ({
  payments: activePayments(householdId),
  adjustments: ACTIVE_ADJUSTMENTS,
}) satisfies Prisma.BillInclude;

export type RuleRow = Prisma.RecurringRuleGetPayload<{ include: ReturnType<typeof scheduleInclude> }>;
export type SubstituteBill = Prisma.BillGetPayload<{ include: ReturnType<typeof billInclude> }>;

export interface RuleSchedule {
  rule: RuleRow;
  /** Stored charges around the window, by due date. */
  charges: Map<string, RuleRow['charges'][number]>;
  /** Stored and projected due dates around the window, in order. */
  dates: string[];
}

export const chargeKey = (ruleId: string, date: string) => `${ruleId}:${date}`;

/**
 * Rules of a household with their charges around [from, to], and the bill that
 * replaces each replaced one (by `chargeKey`). Reads only.
 */
export async function loadSchedules(
  db: Prisma.TransactionClient,
  householdId: string,
  { from, to, today }: { from: Date; to: Date; today: Date },
): Promise<{ schedules: RuleSchedule[]; replacedBy: Map<string, SubstituteBill> }> {
  const lowest = addDays(from, -CANDIDATE_REACH_DAYS);
  const highest = addDays(to, CANDIDATE_REACH_DAYS);
  const rules = await db.recurringRule.findMany({
    where: { householdId },
    include: scheduleInclude(addDays(lowest, -PERIOD_MARGIN_DAYS), addDays(highest, PERIOD_MARGIN_DAYS)),
  });

  const schedules = rules.map((rule): RuleSchedule => {
    const stored = rule.charges.filter((c) => c.dueDate >= lowest && c.dueDate <= highest);
    const charges = new Map(stored.map((c) => [formatIso(c.dueDate), c]));
    // Future occurrences are computed, not stored: reading creates nothing.
    const future = rule.isActive
      ? occurrences({
          start: rule.startDate,
          repeat: rule.frequency as Repeat,
          dayOfMonth: rule.frequency === 'WEEKLY' || rule.frequency === 'BIWEEKLY' ? null : rule.dayOfMonth,
          until: rule.endDate,
          from: lowest > today ? lowest : today,
          to: highest,
        })
      : [];
    // A period that already has its charge (paid, discarded, still due) shows
    // that one only, even after the day of the rule changed (DOM-001).
    const projected = future.filter((date) => !rule.charges.some((c) => samePeriod(rule.frequency, c.dueDate, date)));
    return { rule, charges, dates: [...new Set([...charges.keys(), ...projected.map(formatIso)])].sort() };
  });

  const contractIds = rules.map((r) => r.contractId).filter((id): id is string => id !== null);
  const bills = contractIds.length
    ? await db.bill.findMany({
        where: {
          householdId,
          contractId: { in: contractIds },
          // A credit does not stand in for the charge that is still to come.
          totalAmount: { gte: 0 },
          dueDate: { gte: addDays(from, -BILL_REACH_DAYS), lte: addDays(to, BILL_REACH_DAYS) },
        },
        include: billInclude(householdId),
      })
    : [];

  return { schedules, replacedBy: assignBills(schedules, bills) };
}

/**
 * A bill replaces ONE expected charge of its contract, even when the contract has
 * several rules (service and equipment, say): the closest, preferring the charge
 * whose amount is nearest to the bill.
 */
function assignBills(schedules: RuleSchedule[], bills: SubstituteBill[]): Map<string, SubstituteBill> {
  const replacedBy = new Map<string, SubstituteBill>();
  const ordered = [...bills].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.id.localeCompare(b.id));
  for (const bill of ordered) {
    const candidates = schedules
      .filter((s) => s.rule.contractId === bill.contractId)
      .flatMap(({ rule, dates }) =>
        dates
          .filter((date) => !replacedBy.has(chargeKey(rule.id, date)))
          .map((date) => ({
            key: chargeKey(rule.id, date),
            distance: Math.abs(Date.parse(date) - bill.dueDate.getTime()),
            window: Math.max(rule.toleranceDays, MIN_SUPERSEDE_DAYS) * 86_400_000,
            difference: rule.expectedAmount ? rule.expectedAmount.minus(bill.totalAmount).abs() : null,
          })),
      )
      .filter((c) => c.distance <= c.window)
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          (a.difference && b.difference ? a.difference.comparedTo(b.difference) : 0) ||
          a.key.localeCompare(b.key),
      );
    if (candidates[0]) replacedBy.set(candidates[0].key, bill);
  }
  return replacedBy;
}
