import { toDecimal } from './money';

interface TransferLine {
  amount: { toString(): string };
  currency: string;
  /** Accounts are told apart by id: two of them may have the same name. */
  account: { id: string; currency: string } | null;
  category: unknown;
}

/**
 * Tells the capital of a transfer apart from its fee and from the counterpart
 * legs that close each currency between currencies. Independent of line order.
 */
export function transferLegs<T extends TransferLine>(postings: T[]): { sent?: T; received?: T; fee?: T } {
  const value = (p: T) => toDecimal(p.amount.toString());
  const fee = postings.find((p) => p.category);
  // Only lines in the account's own currency: the others are counterpart legs.
  const own = postings.filter((p) => p.account && p.currency === p.account.currency);
  const leaving = own.filter((p) => value(p).isNegative());
  // The fee also leaves the source account; when it equals the capital, either line will do.
  const feeLine = fee && leaving.find((p) => p.currency === fee.currency && value(p).negated().equals(value(fee)));
  const sent = leaving.find((p) => p !== feeLine);
  const received = own.find((p) => !value(p).isNegative() && p.account!.id !== sent?.account!.id);
  return { sent, received, fee };
}
