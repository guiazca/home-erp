import { Prisma } from '@prisma/client';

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
