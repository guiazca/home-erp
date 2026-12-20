import { Prisma, type StatementStatus } from '@prisma/client';

const ZERO = new Prisma.Decimal(0);

export interface CycleSums {
  /** Charges minus refunds dated in the cycle. Negative when refunds are larger. */
  total: Prisma.Decimal;
  /** Payments made against this statement. */
  paid: Prisma.Decimal;
}

export interface CycleCredit {
  /** Credit balance received from earlier statements. */
  creditBroughtForward: Prisma.Decimal;
  /** Part of that credit used on this statement. */
  creditApplied: Prisma.Decimal;
  /** Still to pay. Never negative. */
  outstanding: Prisma.Decimal;
  /** Credit balance handed to the next statement. */
  creditCarriedForward: Prisma.Decimal;
}

/**
 * Walks the statements of one card, oldest first, moving the credit balance
 * forward. A pure function of each cycle's sums: the order in which purchases,
 * refunds and payments were recorded cannot change the result.
 *
 * Credit only moves forward: it never settles an earlier statement.
 */
export function carryCredit(cycles: CycleSums[]): CycleCredit[] {
  let carry = ZERO;
  return cycles.map(({ total, paid }) => {
    const creditBroughtForward = carry;
    const left = total.minus(paid);
    const due = left.greaterThan(0) ? left : ZERO;
    const surplus = left.lessThan(0) ? left.negated() : ZERO;
    const creditApplied = Prisma.Decimal.min(creditBroughtForward, due);
    carry = creditBroughtForward.minus(creditApplied).plus(surplus);
    return { creditBroughtForward, creditApplied, outstanding: due.minus(creditApplied), creditCarriedForward: carry };
  });
}

type StoredAmounts = {
  totalAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  creditApplied: Prisma.Decimal;
};

/** What was settled on a statement, by payments or by carried credit. */
export function statementSettled(s: StoredAmounts): Prisma.Decimal {
  return s.paidAmount.plus(s.creditApplied);
}

/** What a statement still asks for. */
export function statementOutstanding(s: StoredAmounts): Prisma.Decimal {
  const left = s.totalAmount.minus(statementSettled(s));
  return left.greaterThan(0) ? left : ZERO;
}

/**
 * What a statement is on the household's `today`. Computed when read: the stored
 * status cannot follow the calendar and depends on the order of past writes.
 * The closing day still belongs to the cycle, and the due day is not overdue yet.
 */
export function statementStatus(
  s: StoredAmounts & { closingDate: Date; dueDate: Date },
  today: Date,
): StatementStatus {
  const outstanding = statementOutstanding(s);
  if (outstanding.isZero()) {
    if (s.totalAmount.greaterThan(0) || s.paidAmount.greaterThan(0)) return 'PAID';
  } else if (s.dueDate < today) {
    return 'OVERDUE';
  } else if (statementSettled(s).greaterThan(0)) {
    return 'PARTIALLY_PAID';
  }
  return s.closingDate < today ? 'CLOSED' : 'OPEN';
}

/** Credit balance a statement hands to the next one. */
export function statementCreditCarriedForward(s: StoredAmounts & { creditBroughtForward: Prisma.Decimal }): Prisma.Decimal {
  const surplus = s.paidAmount.minus(s.totalAmount);
  return s.creditBroughtForward.minus(s.creditApplied).plus(surplus.greaterThan(0) ? surplus : ZERO);
}

/**
 * What each statement would still ask for if `delta` were added to the total of
 * one of them (to preview a payment before the movement it replaces is cancelled).
 */
export function outstandingAfterChange<T extends { id: string; totalAmount: Prisma.Decimal; paidAmount: Prisma.Decimal }>(
  statements: T[],
  statementId: string | null,
  delta: Prisma.Decimal,
): Array<T & { outstandingAfter: Prisma.Decimal }> {
  const credit = carryCredit(
    statements.map((s) => ({ total: s.id === statementId ? s.totalAmount.plus(delta) : s.totalAmount, paid: s.paidAmount })),
  );
  return statements.map((s, i) => ({ ...s, outstandingAfter: credit[i]!.outstanding }));
}

/**
 * What a card owes across all its statements, and how much of it is overdue on
 * `today`. The dashboard shows both: a card with several overdue statements must
 * not look like it owes only the oldest one.
 */
export function cardDebt(
  statements: Array<StoredAmounts & { closingDate: Date; dueDate: Date }>,
  today: Date,
): { owed: Prisma.Decimal; overdue: Prisma.Decimal; overdueCount: number } {
  let owed = ZERO;
  let overdue = ZERO;
  let overdueCount = 0;
  for (const s of statements) {
    const outstanding = statementOutstanding(s);
    owed = owed.plus(outstanding);
    if (statementStatus(s, today) === 'OVERDUE') {
      overdue = overdue.plus(outstanding);
      overdueCount += 1;
    }
  }
  return { owed, overdue, overdueCount };
}
