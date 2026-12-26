/**
 * Meal benefit cards against a real PostgreSQL (ADR-0017). Synthetic data only.
 * The first block follows the acceptance cases of issue #24.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Viewer } from '../../src/platform/visibility/holder-visibility';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService, TOP_UP_CATEGORY } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);
const rates = new ExchangeRatesService(prisma);
const reports = new ReportsService(prisma, rates);
const budgets = new BudgetsService(prisma);
const pairing = new TransferPairingService(prisma, transactions, rates, cards);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOV = day('2026-11-15');

async function member(householdId: string, name: string) {
  const userId = newId();
  await prisma.user.create({
    data: { id: userId, email: `${userId}@exemplo.local`, passwordHash: 'not-a-hash', displayName: name },
  });
  const id = newId();
  await prisma.person.create({ data: { id, householdId, displayName: name } });
  await prisma.householdMembership.create({ data: { id: newId(), householdId, userId, personId: id } });
  return id;
}

const card = async (h: string, openingBalance = '0', extra: Record<string, unknown> = {}) =>
  (
    await benefits.create(h, {
      name: `Refeição ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance,
      openingBalanceDate: day('2026-01-01'),
      ...extra,
    })
  ).id;

const bank = async (h: string, holderPersonId?: string, currency = 'EUR') =>
  (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
      holderPersonId,
    })
  ).id;

const balanceOf = async (h: string, id: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === id)!.balance;

const buy = (h: string, cardId: string, categoryId: string, amount: string, extra: Record<string, unknown> = {}) =>
  benefits.purchase(h, cardId, { amount, categoryId, date: day('2026-11-10'), description: 'Compra', ...extra });

const monthly = (h: string, owner?: string) => reports.monthly(h, NOV, { role: 'OWNER', personId: null }, owner);

describe('issue #24 acceptance cases', () => {
  it('1. two holders: benefits total 370, apart from bank balances and net worth', async () => {
    const H = await makeHousehold(prisma, 'BEN-1');
    const a = await member(H.householdId, 'Pessoa A');
    const b = await member(H.householdId, 'Pessoa B');
    await card(H.householdId, '120', { holderPersonId: a });
    await card(H.householdId, '250', { holderPersonId: b });
    await bank(H.householdId);

    const overview = await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, NOV);
    const summary = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, NOV);
    const balances = await reports.balances(H.householdId, NOV, { role: 'OWNER', personId: null });

    expect(overview.totalsByCurrency).toEqual([{ currency: 'EUR', balance: '370.000000' }]);
    expect(summary.balancesByCurrency).toEqual({ EUR: '1000.000000' });
    expect(summary.benefitsByCurrency).toEqual({ EUR: '370.000000' });
    expect(await accounts.totalsByCurrency(H.householdId, { role: 'OWNER', personId: null })).toEqual({ EUR: '1000.000000' });
    expect(balances.netWorth).toBe('1000.000000');
    expect(balances.byCurrency).toEqual([{ currency: 'EUR', balance: '1000.000000' }]);
    expect(balances.benefits.byCurrency).toEqual([{ currency: 'EUR', balance: '370.000000' }]);
  });

  it('2. a confirmed top-up raises the card balance and creates no income anywhere', async () => {
    const H = await makeHousehold(prisma, 'BEN-2');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);

    await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-11-05') });

    expect(await balanceOf(H.householdId, id)).toBe('180.000000');
    expect(await balanceOf(H.householdId, bankId)).toBe('1000.000000');
    const report = await monthly(H.householdId);
    expect(report.income).toBe('0.000000');
    expect(report.byCurrency).toEqual([]);
    const summary = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, NOV);
    expect(summary.month).toMatchObject({ income: '0.000000', expense: '0.000000', byCurrency: [] });
    expect(
      (await reports.annual(H.householdId, 2026, { role: 'OWNER', personId: null })).months.every((m) => m.income === '0.000000'),
    ).toBe(true);
  });

  it('3. a mixed purchase of 65 (40 card + 25 bank) counts 65 once', async () => {
    const H = await makeHousehold(prisma, 'BEN-3');
    const id = await card(H.householdId, '100');
    const bankId = await bank(H.householdId);

    await buy(H.householdId, id, H.expenseCategoryId, '65', { otherPayment: { accountId: bankId, amount: '25' } });

    expect(await balanceOf(H.householdId, id)).toBe('60.000000');
    expect(await balanceOf(H.householdId, bankId)).toBe('975.000000');
    const report = await monthly(H.householdId);
    expect(report.expenses).toBe('65.000000');
    expect(report.expensesByCategory).toEqual([expect.objectContaining({ categoryId: H.expenseCategoryId, total: '65.000000' })]);
    expect((await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, NOV)).month.expense).toBe('65.000000');
    await budgets.setLimit(H.householdId, { month: NOV, categoryId: H.expenseCategoryId, currency: 'EUR', plannedAmount: '200' });
    const status = await budgets.status(H.householdId, NOV, { role: 'OWNER', personId: null });
    expect(status.byCurrency.find((c) => c.currency === 'EUR')!.totals.spent).toBe('65.000000');
    const [movement] = (await benefits.movements(H.householdId, id, { role: 'OWNER', personId: null })).movements;
    expect(movement).toMatchObject({ amount: '-40.000000', otherPayments: [{ amount: '25.000000' }] });
  });

  it('3b. a mixed purchase is split between holders, never counted twice', async () => {
    const H = await makeHousehold(prisma, 'BEN-3B');
    const a = await member(H.householdId, 'Pessoa A');
    const b = await member(H.householdId, 'Pessoa B');
    const id = await card(H.householdId, '100', { holderPersonId: a });
    const bankId = await bank(H.householdId, b);

    await buy(H.householdId, id, H.expenseCategoryId, '65', { otherPayment: { accountId: bankId, amount: '25' } });

    expect((await monthly(H.householdId, a)).expenses).toBe('40.000000');
    expect((await monthly(H.householdId, b)).expenses).toBe('25.000000');
    const people = (await monthly(H.householdId)).expensesByPerson;
    expect(people).toEqual(
      expect.arrayContaining([
        { personId: a, total: '40.000000' },
        { personId: b, total: '25.000000' },
      ]),
    );
  });

  it('4. a reversal of 15 restores balance and expense, linked to the purchase, keeping history', async () => {
    const H = await makeHousehold(prisma, 'BEN-4');
    const id = await card(H.householdId, '100');
    const purchase = await buy(H.householdId, id, H.expenseCategoryId, '65');

    const reversal = await benefits.reverse(H.householdId, id, purchase.id, { amount: '15', date: day('2026-11-12') });

    expect(await balanceOf(H.householdId, id)).toBe('50.000000');
    const report = await monthly(H.householdId);
    expect(report.expenses).toBe('50.000000');
    expect(report.refunds).toBe('15.000000');
    expect(report.income).toBe('0.000000');
    const history = (await benefits.movements(H.householdId, id, { role: 'OWNER', personId: null })).movements;
    expect(history.map((m) => [m.transactionId, m.amount, m.balanceAfter, m.reversalOfId])).toEqual([
      [reversal.id, '15.000000', '50.000000', purchase.id],
      [purchase.id, '-65.000000', '35.000000', null],
    ]);
    expect(history[1]!.reversibleAmount).toBe('50.000000');
  });

  it('5. repeating a request with the same idempotency key never duplicates, even concurrently', async () => {
    const H = await makeHousehold(prisma, 'BEN-5');
    const id = await card(H.householdId);
    const input = { amount: '180', date: day('2026-11-05'), idempotencyKey: 'topup-2026-11-0001' };

    const results = await Promise.all([1, 2, 3, 4, 5].map(() => benefits.topUp(H.householdId, id, input)));

    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await balanceOf(H.householdId, id)).toBe('180.000000');
    await expect(benefits.topUp(H.householdId, id, { ...input, amount: '181' })).rejects.toBeInstanceOf(ConflictException);
    // The same key is independent in another household.
    const other = await makeHousehold(prisma, 'BEN-5B');
    const otherCard = await card(other.householdId);
    expect((await benefits.topUp(other.householdId, otherCard, input)).replayed).toBe(false);
  });

  it('6. another household can neither read nor write a card, nor use its accounts', async () => {
    const A = await makeHousehold(prisma, 'BEN-6A');
    const B = await makeHousehold(prisma, 'BEN-6B');
    const cardA = await card(A.householdId, '100');
    const cardB = await card(B.householdId, '100');
    const bankA = await bank(A.householdId);
    const memberA = await member(A.householdId, 'Pessoa A');
    const purchaseA = await buy(A.householdId, cardA, A.expenseCategoryId, '10');
    const when = day('2026-11-10');

    const attempts = [
      () => benefits.movements(B.householdId, cardA, { role: 'OWNER', personId: null }),
      () => benefits.update(B.householdId, cardA, { name: 'x' }),
      () => benefits.archive(B.householdId, cardA),
      () => benefits.topUp(B.householdId, cardA, { amount: '1', date: when }),
      () => buy(B.householdId, cardA, B.expenseCategoryId, '1'),
      () => benefits.reverse(B.householdId, cardA, purchaseA.id, { amount: '1', date: when }),
      () => benefits.reverse(B.householdId, cardB, purchaseA.id, { amount: '1', date: when }),
      () => buy(B.householdId, cardB, A.expenseCategoryId, '1'),
      () => buy(B.householdId, cardB, B.expenseCategoryId, '2', { otherPayment: { accountId: bankA, amount: '1' } }),
      () => benefits.update(B.householdId, cardB, { holderPersonId: memberA }),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(NotFoundException);

    expect((await benefits.overview(B.householdId, { role: 'OWNER', personId: null }, NOV)).cards.map((c) => c.id)).toEqual([cardB]);
    expect(await balanceOf(A.householdId, cardA)).toBe('90.000000');
    expect(await balanceOf(A.householdId, bankA)).toBe('1000.000000');
  });
});

describe('what may move a benefit card (enforced by the ledger)', () => {
  it('refuses income, cash-out transfers and credit card payments, writing nothing', async () => {
    const H = await makeHousehold(prisma, 'BEN-RULES');
    const id = await card(H.householdId, '500');
    const bankId = await bank(H.householdId);
    const otherCard = await card(H.householdId, '50');
    const credit = await cards.create(H.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createExpense(H.householdId, {
      cardId: credit.id,
      categoryId: H.expenseCategoryId,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'x',
    });
    const count = () => prisma.transaction.count({ where: { householdId: H.householdId } });
    const before = await count();
    const base = { currency: 'EUR', amount: '10', date: day('2026-11-10'), description: 'x' };

    const attempts = [
      () => transactions.createIncome(H.householdId, { ...base, accountId: id, categoryId: H.incomeCategoryId }),
      () => transactions.createTransfer(H.householdId, { ...base, fromAccountId: id, toAccountId: bankId }),
      () => transactions.createTransfer(H.householdId, { ...base, fromAccountId: id, toAccountId: otherCard }),
      () => transactions.payCardStatement(H.householdId, { cardId: credit.id, fromAccountId: id, amount: '10', date: base.date }),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(BadRequestException);

    expect(await count()).toBe(before);
    expect(await balanceOf(H.householdId, id)).toBe('500.000000');
  });

  it('allows a self-funded top-up by transfer: neither income nor expense', async () => {
    const H = await makeHousehold(prisma, 'BEN-SELF');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);

    await transactions.createTransfer(H.householdId, {
      fromAccountId: bankId,
      toAccountId: id,
      amount: '30',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'Carregamento próprio',
    });

    expect(await balanceOf(H.householdId, id)).toBe('30.000000');
    expect((await monthly(H.householdId)).expenses).toBe('0.000000');
  });

  it('cannot be the payment account of a credit card', async () => {
    const H = await makeHousehold(prisma, 'BEN-PAYACC');
    const id = await card(H.householdId);

    await expect(
      cards.create(H.householdId, { name: 'C', currency: 'EUR', closingDay: 20, dueDay: 28, paymentAccountId: id }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is never proposed as one half of a bank transfer', async () => {
    const H = await makeHousehold(prisma, 'BEN-PAIR');
    const id = await card(H.householdId, '100');
    const bankId = await bank(H.householdId);
    await buy(H.householdId, id, H.expenseCategoryId, '20');
    await transactions.createIncome(H.householdId, {
      accountId: bankId,
      categoryId: H.incomeCategoryId,
      amount: '20',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'x',
    });

    const found = await pairing.candidates(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-01'), day('2026-11-30'));

    expect(found.candidates).toHaveLength(0);
    expect((await reports.balances(H.householdId, NOV, { role: 'OWNER', personId: null })).transferCandidateCount).toBe(0);
  });
});

describe('reversals', () => {
  async function setup(label: string) {
    const H = await makeHousehold(prisma, label);
    const id = await card(H.householdId, '100');
    const purchase = await buy(H.householdId, id, H.expenseCategoryId, '65');
    const reverse = (amount: string, extra: Record<string, unknown> = {}) =>
      benefits.reverse(H.householdId, id, purchase.id, { amount, date: day('2026-11-12'), ...extra });
    return { ...H, id, purchase, reverse };
  }

  it('never exceed what the card paid, also under concurrency', async () => {
    const S = await setup('REV-CAP');

    const results = await Promise.allSettled([S.reverse('40'), S.reverse('40'), S.reverse('40')]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(BadRequestException);
    }
    expect(await balanceOf(S.householdId, S.id)).toBe('75.000000');
    await expect(S.reverse('25.01')).rejects.toBeInstanceOf(BadRequestException);
    await S.reverse('25');
    expect(await balanceOf(S.householdId, S.id)).toBe('100.000000');
  });

  it('on a mixed purchase are capped at the card share', async () => {
    const H = await makeHousehold(prisma, 'REV-MIX');
    const id = await card(H.householdId, '100');
    const bankId = await bank(H.householdId);
    const p = await buy(H.householdId, id, H.expenseCategoryId, '65', { otherPayment: { accountId: bankId, amount: '25' } });

    await expect(benefits.reverse(H.householdId, id, p.id, { amount: '40.01', date: day('2026-11-12') })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await benefits.reverse(H.householdId, id, p.id, { amount: '40', date: day('2026-11-12') });
    expect(await balanceOf(H.householdId, id)).toBe('100.000000');
  });

  it('block cancelling or recategorising the purchase until the reversal is cancelled', async () => {
    const S = await setup('REV-LOCK');
    const reversal = await S.reverse('15');
    const otherCategory = newId();
    await prisma.category.create({ data: { id: otherCategory, householdId: S.householdId, name: 'Café', type: 'EXPENSE' } });

    await expect(transactions.cancel(S.householdId, S.purchase.id, 'engano')).rejects.toBeInstanceOf(BadRequestException);
    await expect(transactions.recategorize(S.householdId, S.purchase.id, otherCategory)).rejects.toBeInstanceOf(BadRequestException);
    await expect(transactions.recategorize(S.householdId, reversal.id, otherCategory)).rejects.toBeInstanceOf(BadRequestException);

    await transactions.cancel(S.householdId, reversal.id, 'engano');
    await transactions.cancel(S.householdId, S.purchase.id, 'engano');
    expect(await balanceOf(S.householdId, S.id)).toBe('100.000000');
    const history = (await benefits.movements(S.householdId, S.id, { role: 'OWNER', personId: null })).movements;
    expect(history).toHaveLength(2); // nothing is deleted
    expect(history.every((m) => m.status === 'CANCELLED' && m.balanceAfter === null)).toBe(true);
  });

  it('a cancellation racing a reversal never leaves a reversal of a cancelled purchase', async () => {
    for (let i = 0; i < 5; i++) {
      const S = await setup(`REV-RACE-${i}`);
      await Promise.allSettled([S.reverse('10'), transactions.cancel(S.householdId, S.purchase.id, 'corrida')]);
      const rows = await prisma.transaction.findMany({ where: { householdId: S.householdId, kind: 'EXPENSE' } });
      const original = rows.find((r) => r.id === S.purchase.id)!;
      const activeReversal = rows.some((r) => r.reversalOfId === S.purchase.id && r.status !== 'CANCELLED');
      expect(original.status === 'CANCELLED' && activeReversal).toBe(false);
    }
  });

  it('cannot reverse a top-up, a reversal, or predate the purchase', async () => {
    const S = await setup('REV-BAD');
    const load = await benefits.topUp(S.householdId, S.id, { amount: '10', date: day('2026-11-10') });
    const reversal = await S.reverse('5');
    for (const target of [load.id, reversal.id]) {
      await expect(benefits.reverse(S.householdId, S.id, target, { amount: '1', date: day('2026-11-12') })).rejects.toThrow();
    }
    await expect(S.reverse('1', { date: day('2026-11-09') })).rejects.toBeInstanceOf(BadRequestException);
    expect(await balanceOf(S.householdId, S.id)).toBe('50.000000');
  });
});

describe('card registry, forecast and atomicity', () => {
  it('creates, edits, archives and reactivates with audit; archived cards refuse movements', async () => {
    const H = await makeHousehold(prisma, 'BEN-REG');
    const id = await card(H.householdId, '10', {
      issuerName: 'Emissor Fictício',
      lastFour: '1234',
      country: 'PT',
      expectedTopUpAmount: '180',
      expectedTopUpDay: 5,
    });

    await benefits.update(H.householdId, id, { name: 'Refeição nova', lastFour: null });
    let [view] = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, NOV)).cards;
    expect(view).toMatchObject({
      name: 'Refeição nova',
      issuerName: 'Emissor Fictício',
      lastFour: null,
      country: 'PT',
      expectedTopUp: { amount: '180.000000', day: 5 },
      month: { topUps: '0.000000', topUpDifference: '-180.000000' },
    });

    await benefits.topUp(H.householdId, id, { amount: '170', date: day('2026-11-05') });
    [view] = (await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, NOV)).cards;
    expect(view!.month).toMatchObject({ topUps: '170.000000', topUpDifference: '-10.000000' });
    await expect(benefits.update(H.householdId, id, { openingBalance: '999' })).rejects.toBeInstanceOf(BadRequestException);

    await benefits.archive(H.householdId, id);
    await expect(benefits.topUp(H.householdId, id, { amount: '1', date: day('2026-11-06') })).rejects.toBeInstanceOf(BadRequestException);
    await expect(buy(H.householdId, id, H.expenseCategoryId, '1')).rejects.toBeInstanceOf(BadRequestException);
    expect(await balanceOf(H.householdId, id)).toBe('180.000000');
    await benefits.reactivate(H.householdId, id);

    const events = await prisma.auditEvent.findMany({ where: { householdId: H.householdId, entityId: id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(['account.created', 'account.updated', 'account.archived', 'account.reactivated']);
  });

  it('only manages benefit cards: a bank account is "not found"', async () => {
    const H = await makeHousehold(prisma, 'BEN-NOTCARD');
    const bankId = await bank(H.householdId);
    await expect(benefits.topUp(H.householdId, bankId, { amount: '1', date: day('2026-11-05') })).rejects.toBeInstanceOf(NotFoundException);
    await expect(benefits.update(H.householdId, bankId, { name: 'x' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects zero amounts, a split covering the whole total and mixed currencies', async () => {
    const H = await makeHousehold(prisma, 'BEN-VAL');
    const id = await card(H.householdId, '100');
    const brl = await bank(H.householdId, undefined, 'BRL');
    const eur = await bank(H.householdId);
    await expect(benefits.topUp(H.householdId, id, { amount: '0', date: day('2026-11-05') })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      buy(H.householdId, id, H.expenseCategoryId, '10', { otherPayment: { accountId: eur, amount: '10' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      buy(H.householdId, id, H.expenseCategoryId, '10', { otherPayment: { accountId: brl, amount: '5' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(buy(H.householdId, id, H.incomeCategoryId, '10')).rejects.toBeInstanceOf(BadRequestException);
    expect(await balanceOf(H.householdId, id)).toBe('100.000000');
  });

  it('concurrent first top-ups create a single system category', async () => {
    const H = await makeHousehold(prisma, 'BEN-CAT');
    const ids = await Promise.all([card(H.householdId), card(H.householdId)]);
    await Promise.all(
      ids.flatMap((id) => [1, 2, 3].map(() => benefits.topUp(H.householdId, id, { amount: '1', date: day('2026-11-05') }))),
    );
    expect(await prisma.category.count({ where: { householdId: H.householdId, name: TOP_UP_CATEGORY } })).toBe(1);
  });

  it('is atomic: a forced failure while auditing leaves no transaction or posting', async () => {
    const H = await makeHousehold(prisma, 'BEN-ATOMIC');
    const id = await card(H.householdId, '10');
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION it_fail_audit() RETURNS trigger AS $$ BEGIN IF NEW."householdId" = '${H.householdId}' THEN RAISE EXCEPTION 'forced failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER it_fail_audit BEFORE INSERT ON core.audit_events FOR EACH ROW EXECUTE FUNCTION it_fail_audit()`,
    );
    try {
      await expect(buy(H.householdId, id, H.expenseCategoryId, '5')).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER it_fail_audit ON core.audit_events`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION it_fail_audit()`);
    }
    expect(await prisma.transaction.count({ where: { householdId: H.householdId } })).toBe(0);
    expect(await balanceOf(H.householdId, id)).toBe('10.000000');
  });
});

const OWNER: Viewer = { role: 'OWNER', personId: null };
const decider = { ...OWNER, userId: '00000000-0000-4000-8000-0000000000a1' };

describe('issue #288: top-up matches with bank movements (read-only)', () => {
  it('returns no suggestion for an employer-funded load with no bank movement', async () => {
    const H = await makeHousehold(prisma, 'BEN-MATCH-0');
    const id = await card(H.householdId);
    await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-12-10') });

    const result = await benefits.topUpMatches(H.householdId, id, OWNER);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]!.suggestions).toEqual([]);
  });

  it('flags a self-funded transfer that already loaded the card, without writing anything', async () => {
    const H = await makeHousehold(prisma, 'BEN-MATCH-1');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    await transactions.createTransfer(H.householdId, {
      fromAccountId: bankId,
      toAccountId: id,
      amount: '180',
      currency: 'EUR',
      date: day('2026-12-10'),
      description: 'Carregamento próprio',
    });
    const { id: topUpId } = await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-12-11') });

    const before = await prisma.transaction.count({ where: { householdId: H.householdId } });
    const result = await benefits.topUpMatches(H.householdId, id, OWNER);
    const after = await prisma.transaction.count({ where: { householdId: H.householdId } });

    expect(after).toBe(before);
    expect(result.matches[0]!.topUpId).toBe(topUpId);
    expect(result.matches[0]!.suggestions).toEqual([expect.objectContaining({ kind: 'SAME_LOAD_AS_TRANSFER', daysApart: 1 })]);
  });

  it('ignores outflows with a different amount or outside the window', async () => {
    const H = await makeHousehold(prisma, 'BEN-MATCH-2');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    await transactions.createTransfer(H.householdId, {
      fromAccountId: bankId,
      toAccountId: id,
      amount: '170',
      currency: 'EUR',
      date: day('2026-12-10'),
      description: 'Outro valor',
    });
    await transactions.createTransfer(H.householdId, {
      fromAccountId: bankId,
      toAccountId: id,
      amount: '180',
      currency: 'EUR',
      date: day('2026-11-01'),
      description: 'Fora da janela',
    });
    await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-12-10') });

    const result = await benefits.topUpMatches(H.householdId, id, OWNER);
    expect(result.matches[0]!.suggestions).toEqual([]);
  });

  it('never lists another household movement, and refuses another household card', async () => {
    const A = await makeHousehold(prisma, 'BEN-MATCH-3A');
    const B = await makeHousehold(prisma, 'BEN-MATCH-3B');
    const idA = await card(A.householdId);
    const bankB = await bank(B.householdId);
    const cardB = await card(B.householdId);
    await transactions.createTransfer(B.householdId, {
      fromAccountId: bankB,
      toAccountId: cardB,
      amount: '180',
      currency: 'EUR',
      date: day('2026-12-10'),
      description: 'Outra família',
    });
    await benefits.topUp(A.householdId, idA, { amount: '180', date: day('2026-12-10') });

    const result = await benefits.topUpMatches(A.householdId, idA, OWNER);
    expect(result.matches[0]!.suggestions).toEqual([]);
    await expect(benefits.topUpMatches(A.householdId, cardB, OWNER)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('issue #288: confirming or rejecting a bank source (ADR-0017)', () => {
  /** A self-funded transfer and the top-up it produced, both 180 EUR, one day apart. */
  async function selfFunded(h: string, cardId: string, bankId: string, date = '2026-12-10') {
    await transactions.createTransfer(h, {
      fromAccountId: bankId,
      toAccountId: cardId,
      amount: '180',
      currency: 'EUR',
      date: day(date),
      description: 'Carregamento próprio',
    });
    const { id: topUpId } = await benefits.topUp(h, cardId, { amount: '180', date: day('2026-12-11') });
    const bankTx = await prisma.posting.findFirstOrThrow({
      where: { accountId: bankId, transaction: { householdId: h, kind: 'TRANSFER' } },
      select: { transactionId: true },
    });
    return { topUpId, bankTransactionId: bankTx.transactionId };
  }

  it('records a confirmed link without changing any transaction or balance, and audits it', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-0');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId);

    const txBefore = await prisma.transaction.count({ where: { householdId: H.householdId } });
    const cardBefore = await balanceOf(H.householdId, id);
    const bankBefore = await balanceOf(H.householdId, bankId);

    const link = await benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider);
    expect(link).toEqual(expect.objectContaining({ topUpId, bankTransactionId, status: 'CONFIRMED', matchKind: 'SAME_LOAD_AS_TRANSFER' }));

    expect(await prisma.transaction.count({ where: { householdId: H.householdId } })).toBe(txBefore);
    expect(await balanceOf(H.householdId, id)).toBe(cardBefore);
    expect(await balanceOf(H.householdId, bankId)).toBe(bankBefore);

    const audit = await prisma.auditEvent.findMany({ where: { householdId: H.householdId, action: 'benefit_top_up_link.confirmed' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actorId).toBe(decider.userId);

    const shown = await benefits.topUpMatches(H.householdId, id, OWNER);
    expect(shown.matches[0]!.suggestions[0]).toEqual(expect.objectContaining({ transactionId: bankTransactionId, decision: 'CONFIRMED' }));
  });

  it('repeating the same decision is a no-op, and a rejection replaces a confirmation', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-1');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId);
    const input = { topUpId, bankTransactionId, decision: 'CONFIRMED' as const };

    await benefits.decideTopUpLink(H.householdId, id, input, decider);
    await benefits.decideTopUpLink(H.householdId, id, input, decider);
    expect(await prisma.benefitTopUpLink.count({ where: { householdId: H.householdId } })).toBe(1);

    await benefits.decideTopUpLink(H.householdId, id, { ...input, decision: 'REJECTED' }, decider);
    const rows = await prisma.benefitTopUpLink.findMany({ where: { householdId: H.householdId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('REJECTED');
  });

  it('refuses a pair that the suggestions do not produce', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-2');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId, '2026-11-01');

    await expect(
      benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.benefitTopUpLink.count({ where: { householdId: H.householdId } })).toBe(0);
  });

  it('keeps one confirmed source per top-up and per bank movement', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-3');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId);
    const { id: secondTopUp } = await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-12-12') });

    await benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider);
    // The same bank movement cannot fund a second top-up while the first link is confirmed.
    await expect(
      benefits.decideTopUpLink(H.householdId, id, { topUpId: secondTopUp, bankTransactionId, decision: 'CONFIRMED' }, decider),
    ).rejects.toBeInstanceOf(ConflictException);
    // Rejecting the first link frees the movement.
    await benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'REJECTED' }, decider);
    await expect(
      benefits.decideTopUpLink(H.householdId, id, { topUpId: secondTopUp, bankTransactionId, decision: 'CONFIRMED' }, decider),
    ).resolves.toEqual(expect.objectContaining({ status: 'CONFIRMED' }));
  });

  it('a cancelled top-up releases its bank movement: the reissued top-up can be confirmed (senior review, 01 FIN-05)', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-CANCEL');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId);
    await benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider);

    // The load is cancelled and reissued, as a correction is made: its link must not keep the movement.
    await transactions.cancel(H.householdId, topUpId, 'Carregamento reemitido');
    const { id: reissued } = await benefits.topUp(H.householdId, id, { amount: '180', date: day('2026-12-12') });

    await expect(
      benefits.decideTopUpLink(H.householdId, id, { topUpId: reissued, bankTransactionId, decision: 'CONFIRMED' }, decider),
    ).resolves.toEqual(expect.objectContaining({ status: 'CONFIRMED' }));
  });

  it('re-checks the suggestion under lock: a movement edited meanwhile cannot be confirmed', async () => {
    const H = await makeHousehold(prisma, 'BEN-LINK-5');
    const id = await card(H.householdId);
    const bankId = await bank(H.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(H.householdId, id, bankId);

    // An edit changes the bank outflow to 170 (no longer the top-up's amount) and holds the lock until released.
    let started!: () => void;
    let release!: () => void;
    const startedP = new Promise<void>((r) => (started = r));
    const releaseP = new Promise<void>((r) => (release = r));
    const outflow = await prisma.posting.findFirstOrThrow({
      where: { transactionId: bankTransactionId, amount: { lt: 0 } },
      select: { id: true },
    });
    const edit = prisma.$transaction(async (tx) => {
      await tx.transaction.update({ where: { id: bankTransactionId }, data: { description: 'Editada' } });
      // A booked line never changes (ADR-0057): the movement's lines are written again.
      const lines = await tx.posting.findMany({ where: { transactionId: bankTransactionId } });
      await tx.posting.deleteMany({ where: { transactionId: bankTransactionId } });
      await tx.posting.createMany({
        data: lines.map((l) => ({ ...l, id: newId(), amount: l.id === outflow.id ? '-170' : '170' })),
      });
      started();
      await releaseP;
    });
    await startedP;

    // The decision starts while the edit is open. It must wait for the lock, then see the cancellation.
    const decision = benefits.decideTopUpLink(H.householdId, id, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider);
    await new Promise((r) => setTimeout(r, 200));
    release();
    await edit;

    await expect(decision).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.benefitTopUpLink.count({ where: { householdId: H.householdId } })).toBe(0);
  });

  it('never links across households, and hides bank movements the viewer cannot see (ADR-0050)', async () => {
    const A = await makeHousehold(prisma, 'BEN-LINK-4A');
    const B = await makeHousehold(prisma, 'BEN-LINK-4B');
    const cardA = await card(A.householdId);
    const cardB = await card(B.householdId);
    const bankA = await bank(A.householdId);
    const { topUpId, bankTransactionId } = await selfFunded(A.householdId, cardA, bankA);

    // Household B cannot see or decide A's top-up through any of its cards.
    await expect(benefits.topUpMatches(B.householdId, cardB, OWNER)).resolves.toEqual({ cardId: cardB, currency: 'EUR', matches: [] });
    await expect(
      benefits.decideTopUpLink(
        B.householdId,
        cardB,
        { topUpId, bankTransactionId, decision: 'CONFIRMED' },
        { ...OWNER, userId: decider.userId },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      benefits.decideTopUpLink(A.householdId, cardB, { topUpId, bankTransactionId, decision: 'CONFIRMED' }, decider),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.benefitTopUpLink.count({ where: { householdId: { in: [A.householdId, B.householdId] } } })).toBe(0);

    // A member who is not the holder of the bank account gets no suggestion from it.
    const holder = await member(A.householdId, 'Titular');
    const other = await member(A.householdId, 'Outra pessoa');
    const heldBank = await bank(A.householdId, holder);
    const held = await selfFunded(A.householdId, cardA, heldBank, '2026-12-05');
    const hiddenViewer: Viewer = { role: 'MEMBER', personId: other };
    const seen = await benefits.topUpMatches(A.householdId, cardA, hiddenViewer);
    const seenIds = seen.matches.flatMap((m) => m.suggestions.map((s) => s.transactionId));
    expect(seenIds).not.toContain(held.bankTransactionId);
    await expect(
      benefits.decideTopUpLink(
        A.householdId,
        cardA,
        { topUpId: held.topUpId, bankTransactionId: held.bankTransactionId, decision: 'CONFIRMED' },
        { ...hiddenViewer, userId: decider.userId },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
