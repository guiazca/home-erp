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
  /** Of that, returned money still to be explained, per bill. */
  pending: Map<string, string>;
  /** Left of the debit to allocate to a bill. */
  unallocated: string;
  /**
   * Returned money that would take bills below their total. Whether the bill was
   * lowered or is owed again is for a person to say (C7-C): `paid` keeps it.
   */
  refundsBeyondBills: string;
}

const positive = (v: ReturnType<typeof toDecimal>) => (v.isNegative() ? toDecimal('0') : v);

/**
 * What a debit pays of each bill once money came back on it, whether by a
 * reversal or by a linked refund. Returned money first takes what no bill
 * claimed and then what a bill got above its total: both are certainly not
 * payment of any bill. The rest is pending. The result does not depend on
 * whether the bill or the returned money was recorded first.
 */
export function settleDebit(
  /** The debit as it left the account, before anything came back. */
  grossDebit: string,
  returned: string,
  allocations: Array<{ billId: string; amount: string; billTotal: string }>,
): DebitSettlement {
  const paid = effectiveAllocations(grossDebit, allocations);
  const free = positive(toDecimal(grossDebit).minus(add(...allocations.map((a) => a.amount))));
  const refunds = positive(toDecimal(returned));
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

  // What is left is shared by what each bill still counts as paid.
  const beyond = rest.minus(taken);
  const totalPaid = add(...paid.values());
  const owners = [...paid].filter(([, value]) => toDecimal(value).greaterThan(0));
  let unshared = beyond;
  const pending = new Map<string, string>(
    owners.map(([billId, value], index) => {
      const share =
        index === owners.length - 1 ? unshared : beyond.times(value).dividedBy(totalPaid).toDecimalPlaces(6);
      unshared = unshared.minus(share);
      return [billId, toMoneyString(share)];
    }),
  );

  return {
    paid,
    pending,
    unallocated: toMoneyString(positive(free.minus(refunds))),
    refundsBeyondBills: toMoneyString(beyond),
  };
}
