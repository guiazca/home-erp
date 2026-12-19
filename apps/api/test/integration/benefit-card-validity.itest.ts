/**
 * Benefit balance validity (issue #287) against a real PostgreSQL. Synthetic data
 * only. Dates are far from "today" so the expectations do not depend on the clock.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/benefit-cards/benefit-cards.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const card = async (h: string) =>
  (
    await benefits.create(h, {
      name: `Refeição ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance: '0',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;

describe('benefit balance validity (issue #287)', () => {
  it('a top-up without a registered validity keeps everything in withoutValidity', async () => {
    const H = await makeHousehold(prisma, 'VAL-1');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '100.00', date: day('2026-11-01') });
    const [view] = (await benefits.overview(H.householdId, day('2026-11-15'))).cards;
    expect(view.validity).toEqual({ withoutValidity: '100', scheduled: [], expiringSoon: [], expired: '0', alert: false });
  });

  it('stores the validity the user gave and shows it apart from the rest', async () => {
    const H = await makeHousehold(prisma, 'VAL-2');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '50.00', date: day('2026-11-01'), validUntil: day('2099-06-30') });
    await benefits.topUp(H.householdId, c, { amount: '20.00', date: day('2026-11-02') });
    const [view] = (await benefits.overview(H.householdId, day('2026-11-15'))).cards;
    expect(view.validity.scheduled).toEqual([{ validUntil: '2099-06-30', amount: '50' }]);
    expect(view.validity.withoutValidity).toBe('20');
    expect(view.balance).toBe('70.000000');
  });

  it('consumes the balance expiring soonest first, so the remaining validity is the true one', async () => {
    const H = await makeHousehold(prisma, 'VAL-3');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '50.00', date: day('2026-11-01'), validUntil: day('2099-06-30') });
    await benefits.topUp(H.householdId, c, { amount: '30.00', date: day('2026-11-02'), validUntil: day('2099-01-10') });
    await benefits.purchase(H.householdId, c, {
      amount: '40.00',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Compra',
    });
    const [view] = (await benefits.overview(H.householdId, day('2026-11-15'))).cards;
    expect(view.validity.scheduled).toEqual([{ validUntil: '2099-06-30', amount: '40' }]);
  });

  it('shows an expired load as expired, not as available', async () => {
    const H = await makeHousehold(prisma, 'VAL-4');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '12.00', date: day('2026-01-02'), validUntil: day('2000-01-01') });
    const [view] = (await benefits.overview(H.householdId, day('2026-11-15'))).cards;
    expect(view.validity.expired).toBe('12');
    expect(view.validity.scheduled).toEqual([]);
  });

  it('a retry with the same key but a different validity is a conflict, not a silent replay', async () => {
    const H = await makeHousehold(prisma, 'VAL-5');
    const c = await card(H.householdId);
    const key = `k-${newId().slice(-8)}`;
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), idempotencyKey: key, validUntil: day('2099-01-01') });
    await expect(
      benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), idempotencyKey: key }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('never shows another household its validity (isolation)', async () => {
    const A = await makeHousehold(prisma, 'VAL-6A');
    const B = await makeHousehold(prisma, 'VAL-6B');
    const cA = await card(A.householdId);
    await benefits.topUp(A.householdId, cA, { amount: '99.00', date: day('2026-11-01'), validUntil: day('2099-01-01') });
    const viewsB = (await benefits.overview(B.householdId, day('2026-11-15'))).cards;
    expect(viewsB.find((v) => v.id === cA)).toBeUndefined();
    expect(viewsB).toEqual([]);
  });
});
