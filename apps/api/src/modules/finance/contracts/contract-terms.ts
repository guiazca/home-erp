import type { Contract, ContractPriceVersion } from '@prisma/client';
import { formatIso } from '../../../shared/dates';
import type { ContractTerms } from './three-level-audit';

type Money = { toString(): string } | null;

/** The versions in force, oldest first: what a query of a contract must include. */
export const PRICE_VERSIONS = { where: { supersededAt: null }, orderBy: { effectiveFrom: 'asc' as const } };

type Priced = Pick<Contract, 'priceType' | 'contractedAmount' | 'discountAmount' | 'promoEndsOn' | 'toleranceAmount'>;

/**
 * The price terms that applied on a date (D13): the latest version starting on or
 * before it. Before the first version, the first one: the contract itself says
 * from when it exists. Without versions, the contract's own columns.
 */
export function priceOn(c: Priced, versions: ContractPriceVersion[], date: string): Priced {
  const version = versions.filter((v) => formatIso(v.effectiveFrom) <= date).at(-1) ?? versions[0];
  if (!version) return c;
  return {
    priceType: version.priceType,
    contractedAmount: version.contractedAmount,
    discountAmount: version.discountAmount,
    promoEndsOn: version.discountEndsOn,
    toleranceAmount: version.toleranceAmount,
  };
}

/** Maps a stored contract to the terms the pure audit understands, as of `date`. */
export function toTerms(c: Contract & { priceVersions?: ContractPriceVersion[] }, date: string): ContractTerms {
  const text = (v: Money) => (v ? v.toString() : null);
  const price = priceOn(c, c.priceVersions ?? [], date);
  return {
    priceType: price.priceType ?? 'FIXED',
    currency: c.currency,
    contractedAmount: text(price.contractedAmount),
    discountAmount: text(price.discountAmount),
    discountEndsOn: price.promoEndsOn ? formatIso(price.promoEndsOn) : null,
    toleranceAmount: text(price.toleranceAmount) ?? '0',
    startDate: formatIso(c.startDate),
    endDate: c.endDate ? formatIso(c.endDate) : null,
  };
}
