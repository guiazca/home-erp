import type { Contract } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { priceOn, toTerms } from './contract-terms';

const money = (value: string) => ({ toString: () => value });
const amountOf = (priced: { contractedAmount: unknown }) => String(priced.contractedAmount);

const contract = {
  priceType: 'FIXED',
  contractedAmount: money('100'),
  discountAmount: null,
  promoEndsOn: null,
  toleranceAmount: null,
  currency: 'BRL',
  startDate: new Date('2026-01-01T00:00:00.000Z'),
  endDate: null,
} as unknown as Contract;

const version = (effectiveFrom: string, contractedAmount: string, extra: Record<string, unknown> = {}) =>
  ({
    effectiveFrom: new Date(`${effectiveFrom}T00:00:00.000Z`),
    priceType: 'FIXED',
    contractedAmount: money(contractedAmount),
    discountAmount: null,
    discountEndsOn: null,
    toleranceAmount: null,
    ...extra,
  }) as never;

describe('priceOn (D13)', () => {
  const versions = [version('2026-01-01', '100'), version('2026-06-01', '120'), version('2026-09-01', '150')];

  it('uses the latest version starting on or before the date', () => {
    expect(amountOf(priceOn(contract, versions, '2026-07-15'))).toBe('120');
    expect(amountOf(priceOn(contract, versions, '2026-06-01'))).toBe('120');
    expect(amountOf(priceOn(contract, versions, '2026-12-31'))).toBe('150');
  });

  it('uses the first version before the first effective date (the contract says from when it exists)', () => {
    expect(amountOf(priceOn(contract, versions, '2025-03-01'))).toBe('100');
  });

  it('falls back to the contract’s own columns when there are no versions', () => {
    expect(priceOn(contract, [], '2026-07-15')).toBe(contract);
  });

  it('maps the version columns, renaming the promo end date', () => {
    const v = [version('2026-01-01', '100', { discountAmount: money('10'), discountEndsOn: new Date('2026-03-31T00:00:00.000Z') })];
    const priced = priceOn(contract, v, '2026-02-01');
    expect(priced.priceType).toBe('FIXED');
    expect(amountOf(priced)).toBe('100');
    expect(String(priced.discountAmount)).toBe('10');
    expect(priced.promoEndsOn).toEqual(new Date('2026-03-31T00:00:00.000Z'));
    expect(priced.toleranceAmount).toBeNull();
  });
});

describe('toTerms', () => {
  it('maps a stored contract to the pure audit terms as of the date', () => {
    const terms = toTerms({ ...contract, priceVersions: [version('2026-01-01', '100')] }, '2026-02-01');
    expect(terms).toEqual({
      priceType: 'FIXED',
      currency: 'BRL',
      contractedAmount: '100',
      discountAmount: null,
      discountEndsOn: null,
      toleranceAmount: '0',
      startDate: '2026-01-01',
      endDate: null,
    });
  });

  it('defaults the price type to FIXED and keeps the end date when present', () => {
    const terms = toTerms(
      { ...contract, priceType: null, endDate: new Date('2027-01-01T00:00:00.000Z') } as never,
      '2026-02-01',
    );
    expect(terms.priceType).toBe('FIXED');
    expect(terms.endDate).toBe('2027-01-01');
  });
});
