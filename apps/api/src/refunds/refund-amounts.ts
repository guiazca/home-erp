import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Decimal } from 'decimal.js';
import { add, toDecimal } from '../shared/money';

/** What a transaction must carry for its refundable amounts to be computed. */
export const AMOUNTS_SELECT = {
  id: true,
  kind: true,
  status: true,
  date: true,
  description: true,
  reversalOfId: true,
  postings: { select: { accountId: true, categoryId: true, amount: true, currency: true } },
  reversals: {
    where: { status: { not: 'CANCELLED' } },
    select: { postings: { where: { categoryId: { not: null } }, select: { amount: true } } },
  },
  refundsReceived: { where: { unlinkedAt: null }, select: { amount: true } },
  refundsGiven: { where: { unlinkedAt: null }, select: { amount: true } },
  installment: { select: { sequence: true, plan: { select: { id: true, installmentCount: true, purchaseDate: true } } } },
} satisfies Prisma.TransactionSelect;

export type AmountsRow = Prisma.TransactionGetPayload<{ select: typeof AMOUNTS_SELECT }>;

const sum = (rows: { amount: { toString(): string } }[]) => add(...rows.map((r) => r.amount.toString()));

/** When the thing was bought: installments are dated on their due dates. */
export function purchaseDateOf(expense: { date: Date; installment: { plan: { purchaseDate: Date } } | null }): Date {
  return expense.installment?.plan.purchaseDate ?? expense.date;
}

/** Money cannot refund a purchase made after it arrived (C10). Same day is fine. */
/** A refusal by catalog code and values (ADR-0036): the text lives in the errors catalog. */
export interface RefundRefusal {
  messageCode: string;
  messageParams?: Record<string, string>;
}

export function chronologyProblem(credit: { date: Date }, expense: Pick<AmountsRow, 'date' | 'installment' | 'description'>): RefundRefusal | null {
  const bought = purchaseDateOf(expense);
  if (credit.date >= bought) return null;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { messageCode: 'REFUND_CREDIT_BEFORE_PURCHASE', messageParams: { date: iso(credit.date), description: expense.description, purchaseDate: iso(bought) } };
}

export interface ExpenseAmounts {
  currency: string;
  gross: Decimal;
  /** Refunds booked against the purchase itself (benefit card reversals). */
  reversed: Decimal;
  /** Money received elsewhere and linked to this expense. */
  linked: Decimal;
  /** gross − reversed − linked: what can still be linked, and the net cost. */
  eligible: Decimal;
}

/** Why a transaction cannot be refunded, or null when it can. */
export function expenseProblem(t: AmountsRow): RefundRefusal | null {
  if (t.kind !== 'EXPENSE') return { messageCode: 'REFUND_EXPENSE_NOT_REFUNDABLE_KIND' };
  if (t.status === 'CANCELLED' || t.status === 'PLANNED') return { messageCode: 'REFUND_EXPENSE_NOT_ACTIVE' };
  if (t.reversalOfId) return { messageCode: 'REFUND_REVERSAL_NOT_REFUNDABLE' };
  const category = t.postings.filter((p) => p.categoryId !== null);
  if (category.length !== 1 || !toDecimal(category[0]!.amount.toString()).greaterThan(0)) {
    return { messageCode: 'REFUND_EXPENSE_NOT_SINGLE_CATEGORY' };
  }
  return null;
}

export function expenseAmounts(t: AmountsRow): ExpenseAmounts {
  const line = t.postings.find((p) => p.categoryId !== null)!;
  const gross = toDecimal(line.amount.toString());
  const reversed = sum(t.reversals.flatMap((r) => r.postings)).negated();
  const linked = sum(t.refundsReceived);
  return { currency: line.currency, gross, reversed, linked, eligible: gross.minus(reversed).minus(linked) };
}

export interface CreditAmounts {
  currency: string;
  received: Decimal;
  linked: Decimal;
  /** Stays unidentified income. */
  remaining: Decimal;
}

export function creditProblem(t: AmountsRow): RefundRefusal | null {
  if (t.kind !== 'INCOME') return { messageCode: 'REFUND_CREDIT_NOT_INCOME' };
  if (t.status === 'CANCELLED' || t.status === 'PLANNED') return { messageCode: 'REFUND_CREDIT_NOT_ACTIVE' };
  const money = t.postings.filter((p) => p.accountId !== null);
  if (money.length !== 1 || !toDecimal(money[0]!.amount.toString()).greaterThan(0)) {
    return { messageCode: 'REFUND_CREDIT_NOT_SINGLE_RECEIVED' };
  }
  return null;
}

export function creditAmounts(t: AmountsRow): CreditAmounts {
  const line = t.postings.find((p) => p.accountId !== null)!;
  const received = toDecimal(line.amount.toString());
  const linked = sum(t.refundsGiven);
  return { currency: line.currency, received, linked, remaining: received.minus(linked) };
}

export function assertValid(problem: RefundRefusal | null): void {
  if (problem) throw new BadRequestException(problem);
}
