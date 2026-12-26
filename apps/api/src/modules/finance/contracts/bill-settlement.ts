import type { Prisma } from '@prisma/client';
import { textOrCode } from '../../../shared/error-catalog';
import { add, moneyText, toDecimal, toMoneyString } from '../../../shared/money';
import { settleDebit } from './allocations';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/**
 * How a service bill stands, from the debits linked to it, the money returned on
 * them and what a person decided about that money (decision C7-C). The only
 * calculation: the calendar, the audit and the bill screens use it.
 */

export const DEBIT_INCLUDE = {
  postings: { include: { account: { select: { name: true } } } },
  reversals: { where: { status: COUNTED_STATUS }, include: { postings: true } },
  billPayments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { bill: { select: { totalAmount: true } } } },
  refundsReceived: { where: { unlinkedAt: null }, select: { amount: true, currency: true } },
} satisfies Prisma.TransactionInclude;
export type DebitRow = Prisma.TransactionGetPayload<{ include: typeof DEBIT_INCLUDE }>;

const categoryAmount = (postings: Array<{ categoryId: string | null; currency: string; amount: Prisma.Decimal }>, currency: string) =>
  postings.find((p) => p.categoryId !== null && p.currency === currency)?.amount.toString() ?? null;

/** The expense category line of a debit, before anything came back. */
export const grossAmount = (t: DebitRow, currency: string): string | null => {
  const line = categoryAmount(t.postings, currency);
  return line === null ? null : toMoneyString(line);
};

/** Money that came back on this debit: its reversals and the refunds linked to it. */
export const returnedAmount = (t: DebitRow, currency: string): string => {
  const reversed = add(...t.reversals.map((r) => categoryAmount(r.postings, currency) ?? '0')).negated();
  const linked = add(...t.refundsReceived.filter((r) => r.currency === currency).map((r) => r.amount.toString()));
  return toMoneyString(reversed.plus(linked));
};

export const allocationsOf = (t: DebitRow) =>
  t.billPayments.map((a) => ({ billId: a.billId, amount: a.amount.toString(), billTotal: a.bill.totalAmount.toString() }));

export const settlementOf = (t: DebitRow, currency: string) =>
  settleDebit(grossAmount(t, currency) ?? '0', returnedAmount(t, currency), allocationsOf(t));

export interface Adjustment {
  kind: 'REDUCTION' | 'REOPENED';
  amount: { toString(): string };
}

export interface BillStanding {
  /** As the bill was issued. */
  billTotal: string;
  /** Lowered by the provider: billed less, nothing owed for it. */
  reduced: string;
  /** Payment returned: owed again. */
  reopened: string;
  /**
   * Returned money nobody has explained yet. The bill keeps counting it as paid:
   * no new debt is assumed.
   */
  pending: string;
  /** `billTotal` less the reductions: what is compared with contracts and debits. */
  billed: string;
  paid: string;
  outstanding: string;
}

export function billStanding(
  bill: { id: string; totalAmount: { toString(): string }; currency: string },
  debits: DebitRow[],
  adjustments: Adjustment[],
): BillStanding {
  const settlements = debits.map((t) => settlementOf(t, bill.currency));
  const paidByDebits = add(...settlements.map((s) => s.paid.get(bill.id) ?? '0'));
  const returned = add(...settlements.map((s) => s.pending.get(bill.id) ?? '0'));
  const decided = (kind: Adjustment['kind']) => add(...adjustments.filter((a) => a.kind === kind).map((a) => a.amount.toString()));
  const reduced = decided('REDUCTION');
  const reopened = decided('REOPENED');
  const pending = returned.minus(reduced).minus(reopened);
  const billed = toDecimal(bill.totalAmount.toString()).minus(reduced);
  const paid = paidByDebits.minus(reduced).minus(reopened);
  const left = billed.minus(paid);
  return {
    billTotal: toMoneyString(bill.totalAmount.toString()),
    reduced: toMoneyString(reduced),
    reopened: toMoneyString(reopened),
    pending: toMoneyString(pending.isNegative() ? toDecimal('0') : pending),
    billed: toMoneyString(billed),
    paid: toMoneyString(paid),
    outstanding: toMoneyString(left.isNegative() ? toDecimal('0') : left),
  };
}

export const activePayments = (householdId: string) => ({
  where: { householdId, transaction: { kind: 'EXPENSE' as const, status: COUNTED_STATUS } },
  include: { transaction: { include: DEBIT_INCLUDE } },
});

export const ACTIVE_ADJUSTMENTS = {
  where: { revokedAt: null },
  orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
};

/** A bill locked until commit: decisions and the changes that undo them queue here. */
export async function lockBillStanding(tx: Prisma.TransactionClient, householdId: string, billId: string) {
  await tx.$queryRaw`SELECT id FROM finance.bills WHERE id = ${billId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
  const bill = await tx.bill.findFirst({
    where: { id: billId, householdId },
    include: { payments: activePayments(householdId), adjustments: ACTIVE_ADJUSTMENTS },
  });
  if (!bill) return null;
  const standing = billStanding(
    bill,
    bill.payments.map((p) => p.transaction),
    bill.adjustments,
  );
  return { bill, standing };
}

/**
 * After a change to links or movements: a decision about money that is no longer
 * returned is withdrawn, newest first, in the same transaction and audited. The
 * person decides again if it comes back.
 */
export async function revokeStaleAdjustments(
  tx: Prisma.TransactionClient,
  householdId: string,
  changed: { transactionIds?: string[]; billIds?: string[] },
  actorId?: string,
): Promise<void> {
  const linked = changed.transactionIds?.length
    ? await tx.billPayment.findMany({
        where: { householdId, transactionId: { in: changed.transactionIds } },
        select: { billId: true },
      })
    : [];
  const billIds = [...new Set([...(changed.billIds ?? []), ...linked.map((l) => l.billId)])].sort();
  for (const billId of billIds) {
    // Locked before counting (CON-001, ADR-0027: movements, then bills): a decision
    // being written on this bill is waited for and seen, never missed.
    const found = await lockBillStanding(tx, householdId, billId);
    if (!found || found.bill.adjustments.length === 0) continue;
    const { bill, standing } = found;
    // What is returned now, before any decision.
    const returned = billStanding(
      bill,
      bill.payments.map((p) => p.transaction),
      [],
    ).pending;
    let decided = add(standing.reduced, standing.reopened);
    for (const adjustment of [...bill.adjustments].reverse()) {
      if (decided.lessThanOrEqualTo(returned)) break;
      decided = decided.minus(adjustment.amount.toString());
      const reason = textOrCode('CONTRACT_BILL_AUTO_REVOKED');
      await tx.billAdjustment.update({
        where: { id: adjustment.id },
        data: { revokedAt: new Date(), revokedById: actorId, revokeReason: reason },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: 'SYSTEM',
          actorId,
          action: 'bill.adjustment_revoked',
          entityType: 'Bill',
          entityId: billId,
          reason: `${reason} ${adjustment.kind} ${moneyText(adjustment.amount.toString(), bill.currency)}`,
        },
      });
    }
  }
}
