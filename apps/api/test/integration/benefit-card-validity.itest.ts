/**
 * Benefit balance validity (issue #287) against a real PostgreSQL. Synthetic data
 * only. Dates are far from "today" so the expectations do not depend on the clock.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { newId } from '../../src/shared/id';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';

const { prisma, ledger, accounts } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const inbox = new InboxService(prisma, new RecurringService(prisma), undefined, benefits);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const card = async (h: string, extra: Record<string, unknown> = {}) =>
  (
    await benefits.create(h, {
      name: `Refeição ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance: '0',
      openingBalanceDate: day('2026-01-01'),
      ...extra,
    })
  ).id;
/** Civil date `n` days from now, in UTC, for alert-window tests. */
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dayOf = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('benefit balance validity (issue #287)', () => {
  it('a top-up without a registered validity keeps everything in withoutValidity', async () => {
    const H = await makeHousehold(prisma, 'VAL-1');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '100.00', date: day('2026-11-01') });
    const view = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards[0]!;
    expect(view.validity).toEqual({ withoutValidity: '100', scheduled: [], expiringSoon: [], expired: '0', alert: false });
  });

  it('stores the validity the user gave and shows it apart from the rest', async () => {
    const H = await makeHousehold(prisma, 'VAL-2');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '50.00', date: day('2026-11-01'), validUntil: day('2099-06-30') });
    await benefits.topUp(H.householdId, c, { amount: '20.00', date: day('2026-11-02') });
    const view = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards[0]!;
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
    const view = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards[0]!;
    expect(view.validity.scheduled).toEqual([{ validUntil: '2099-06-30', amount: '40' }]);
  });

  it('spends the dated load before the opening balance, which has no validity (ADR-0039 §3)', async () => {
    const H = await makeHousehold(prisma, 'VAL-OPEN');
    const c = await card(H.householdId, { openingBalance: '100.00' });
    await benefits.topUp(H.householdId, c, { amount: '50.00', date: day('2026-11-01'), validUntil: day('2099-06-30') });
    await benefits.purchase(H.householdId, c, {
      amount: '30.00',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Compra',
    });
    const view = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards[0]!;
    expect(view.balance).toBe('120.000000');
    expect(view.validity.scheduled).toEqual([{ validUntil: '2099-06-30', amount: '20' }]);
    expect(view.validity.withoutValidity).toBe('100');
  });

  it('shows an expired load as expired, not as available', async () => {
    const H = await makeHousehold(prisma, 'VAL-4');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '12.00', date: day('2026-01-02'), validUntil: day('2000-01-01') });
    const view = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards[0]!;
    expect(view.validity.expired).toBe('12');
    expect(view.validity.scheduled).toEqual([]);
  });

  it('a retry with the same key but a different validity is a conflict, not a silent replay', async () => {
    const H = await makeHousehold(prisma, 'VAL-5');
    const c = await card(H.householdId);
    const key = `k-${newId().slice(-8)}`;
    await benefits.topUp(H.householdId, c, {
      amount: '10.00',
      date: day('2026-11-01'),
      idempotencyKey: key,
      validUntil: day('2099-01-01'),
    });
    await expect(
      benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), idempotencyKey: key }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('never shows another household its validity (isolation)', async () => {
    const A = await makeHousehold(prisma, 'VAL-6A');
    const B = await makeHousehold(prisma, 'VAL-6B');
    const cA = await card(A.householdId);
    await benefits.topUp(A.householdId, cA, { amount: '99.00', date: day('2026-11-01'), validUntil: day('2099-01-01') });
    const viewsB = (await benefits.overview(B.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards;
    expect(viewsB.find((v) => v.id === cA)).toBeUndefined();
    expect(viewsB).toEqual([]);
  });

  it('uses the window each card configured, and 30 days when none is set', async () => {
    const H = await makeHousehold(prisma, 'VAL-7');
    const short = await card(H.householdId, { validityAlertDays: 5 });
    const shortIn3 = await card(H.householdId, { validityAlertDays: 2 });
    const byDefault = await card(H.householdId);
    await benefits.topUp(H.householdId, short, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(3)) });
    await benefits.topUp(H.householdId, shortIn3, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(10)) });
    await benefits.topUp(H.householdId, byDefault, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(10)) });
    const views = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).cards;
    expect(views.find((v) => v.id === short)!.validity.alert).toBe(true);
    expect(views.find((v) => v.id === shortIn3)!.validity.alert).toBe(false);
    expect(views.find((v) => v.id === byDefault)!.validity.alert).toBe(true);
  });

  it('rejects a window that is negative or not a whole number of days', async () => {
    const H = await makeHousehold(prisma, 'VAL-8');
    await expect(card(H.householdId, { validityAlertDays: -1 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(card(H.householdId, { validityAlertDays: 1.5 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists only the expiring balances, for the attention list', async () => {
    const H = await makeHousehold(prisma, 'VAL-9');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(3)) });
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-02'), validUntil: dayOf(inDays(200)) });
    const expiring = await benefits.expiringValidity(H.householdId, { role: 'OWNER', personId: null });
    expect(expiring).toEqual([expect.objectContaining({ cardId: c, validUntil: inDays(3), amount: '10' })]);
  });

  it('creates one attention item per card and expiry day, without duplicates on a second run', async () => {
    const H = await makeHousehold(prisma, 'VAL-10');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(3)) });
    expect((await inbox.runChecks(H.householdId)).benefitValidity).toBe(1);
    expect((await inbox.runChecks(H.householdId)).benefitValidity).toBe(0);
    const items = await prisma.reviewItem.findMany({ where: { householdId: H.householdId, kind: 'BENEFIT_VALIDITY' } });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ subjectType: 'FinancialAccount', subjectId: c, severity: 'MEDIUM' });
  });

  it('an attention item written with the old ISO date in its title still counts, so the copy change does not duplicate it', async () => {
    const H = await makeHousehold(prisma, 'VAL-11');
    const c = await card(H.householdId);
    const validUntil = inDays(3);
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(validUntil) });
    expect((await inbox.runChecks(H.householdId)).benefitValidity).toBe(1);

    // Item criado antes do texto novo: título com a data em ISO.
    const [item] = await prisma.reviewItem.findMany({ where: { householdId: H.householdId, kind: 'BENEFIT_VALIDITY' } });
    const [y, m, d] = validUntil.split('-');
    await prisma.reviewItem.update({ where: { id: item!.id }, data: { title: item!.title.replace(`${d}/${m}/${y}`, validUntil) } });
    expect(item!.title).toContain(`${d}/${m}/${y}`);

    expect((await inbox.runChecks(H.householdId)).benefitValidity).toBe(0);
    expect(await prisma.reviewItem.count({ where: { householdId: H.householdId, kind: 'BENEFIT_VALIDITY' } })).toBe(1);
  });

  it('the daily check does not raise again what the person dismissed, while the button still does', async () => {
    const H = await makeHousehold(prisma, 'VAL-12');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(3)) });
    const items = () => prisma.reviewItem.findMany({ where: { householdId: H.householdId, kind: 'BENEFIT_VALIDITY' } });

    expect(await inbox.runScheduledChecks(H.householdId)).toMatchObject({ benefitValidity: 1, failed: [] });
    expect(await inbox.runScheduledChecks(H.householdId)).toMatchObject({ benefitValidity: 0, failed: [] });

    const [item] = await items();
    await prisma.reviewItem.update({ where: { id: item!.id }, data: { status: 'DISMISSED' } });
    // Every day, on its own: silent. Without this the dismissed item would come back each morning.
    expect(await inbox.runScheduledChecks(H.householdId)).toMatchObject({ benefitValidity: 0, failed: [] });
    expect(await items()).toHaveLength(1);
    // «Verificar agora» keeps what it did before: the person asked, so it is raised again.
    expect((await inbox.runChecks(H.householdId)).benefitValidity).toBe(1);
    expect(await items()).toHaveLength(2);
  });

  it('the daily check leaves the uncategorised list alone, and one check that fails does not stop the others', async () => {
    const H = await makeHousehold(prisma, 'VAL-13');
    const c = await card(H.householdId);
    await benefits.topUp(H.householdId, c, { amount: '10.00', date: day('2026-11-01'), validUntil: dayOf(inDays(3)) });
    const broken = new RecurringService(prisma);
    broken.detectMissingCharges = () => Promise.reject(new Error('synthetic failure'));
    const result = await new InboxService(prisma, broken, undefined, benefits).runScheduledChecks(H.householdId);
    expect(result).toMatchObject({ missingCharges: 0, benefitValidity: 1, failed: ['missing-charges'] });
    expect(result).not.toHaveProperty('uncategorized');
  });
});
