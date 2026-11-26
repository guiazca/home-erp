import { add, toDecimal, toMoneyString } from '../shared/money';

/**
 * What each allocation of a bank debit really pays. A debit may pay several
 * bills; refunds of the debit first consume what was never allocated, and only
 * then reduce the allocations, in proportion. The last one takes the rounding
 * remainder so the parts never add up to more than the money that left.
 */
export function effectiveAllocations(
  netDebit: string,
  allocations: Array<{ billId: string; amount: string }>,
): Map<string, string> {
  const total = add(...allocations.map((a) => a.amount));
  const net = toDecimal(netDebit).isNegative() ? toDecimal('0') : toDecimal(netDebit);
  if (net.greaterThanOrEqualTo(total)) {
    return new Map(allocations.map((a) => [a.billId, toMoneyString(a.amount)]));
  }
  let remaining = net;
  return new Map(
    allocations.map((a, index) => {
      const share =
        index === allocations.length - 1 ? remaining : net.times(a.amount).dividedBy(total).toDecimalPlaces(6);
      remaining = remaining.minus(share);
      return [a.billId, toMoneyString(share)];
    }),
  );
}

export interface DebitSettlement {
  /** What the debit pays of each bill. */
  paid: Map<string, string>;
  /** Left of the debit to allocate to a bill. */
  unallocated: string;
  /**
   * Linked refunds that would take a bill below its total. Whether that means
   * the bill was lowered (a credit note) or is owed again is not known here
   * (open question C7): the bill keeps what it had.
   */
  refundsBeyondBills: string;
}

const positive = (v: ReturnType<typeof toDecimal>) => (v.isNegative() ? toDecimal('0') : v);

/**
 * `effectiveAllocations`, then the money received back and linked to the debit
 * (ADR-0019). A linked refund first takes what no bill claimed and then what a
 * bill got above its total: both are certainly not payment of any bill. The
 * result does not depend on whether the bill or the refund was linked first.
 */
export function settleDebit(
  /** The debit net of its own reversals. */
  netDebit: string,
  linkedRefunds: string,
  allocations: Array<{ billId: string; amount: string; billTotal: string }>,
): DebitSettlement {
  const paid = effectiveAllocations(netDebit, allocations);
  const free = positive(toDecimal(netDebit).minus(add(...allocations.map((a) => a.amount))));
  const refunds = positive(toDecimal(linkedRefunds));
  const rest = positive(refunds.minus(free));

  const excess = allocations.map((a) => ({
    billId: a.billId,
    over: positive(toDecimal(paid.get(a.billId)!).minus(a.billTotal)),
  }));
  const over = excess.filter((e) => e.over.greaterThan(0));
  const totalOver = add(...over.map((e) => e.over.toString()));
  const taken = rest.lessThan(totalOver) ? rest : totalOver;

  let left = taken;
  over.forEach((e, index) => {
    const share = index === over.length - 1 ? left : taken.times(e.over).dividedBy(totalOver).toDecimalPlaces(6);
    left = left.minus(share);
    paid.set(e.billId, toMoneyString(toDecimal(paid.get(e.billId)!).minus(share)));
  });

  return {
    paid,
    unallocated: toMoneyString(positive(free.minus(refunds))),
    refundsBeyondBills: toMoneyString(rest.minus(taken)),
  };
}
