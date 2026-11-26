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
