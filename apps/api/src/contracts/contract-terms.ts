import type { Contract } from '@prisma/client';
import { formatIso } from '../shared/dates';
import type { ContractTerms } from './three-level-audit';

type Money = { toString(): string } | null;

/** Maps a stored contract to the terms the pure audit understands. */
export function toTerms(c: Contract): ContractTerms {
  const text = (v: Money) => (v ? v.toString() : null);
  return {
    priceType: c.priceType ?? 'FIXED',
    currency: c.currency,
    contractedAmount: text(c.contractedAmount),
    discountAmount: text(c.discountAmount),
    discountEndsOn: c.promoEndsOn ? formatIso(c.promoEndsOn) : null,
    toleranceAmount: text(c.toleranceAmount) ?? '0',
    startDate: formatIso(c.startDate),
    endDate: c.endDate ? formatIso(c.endDate) : null,
  };
}
