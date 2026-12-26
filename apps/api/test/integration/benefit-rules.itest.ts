/**
 * Benefit card rules (ADR-0017) against a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { householdToday } from '../../src/shared/household-today';
import { formatIso } from '../../src/shared/dates';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, transactions } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const calendar = new CalendarService(prisma);
const dashboard = new DashboardService(prisma, accounts, calendar, new ReportsService(prisma, new ExchangeRatesService(prisma)));
const recurring = new RecurringService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

const account = async (h: string, currency: string, openingBalance = '1000') =>
  (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance,
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;

const mealCard = async (h: string, currency = 'EUR') =>
  (
    await benefits.create(h, {
      name: `Refeição ${newId().slice(-6)}`,
      currency,
      openingBalance: '200',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;

const balances = async (h: string) => (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).map((a) => [a.id, a.balance]);

describe('a self-funded top-up is a transfer in one currency (DOM-012, ADR-0017 §6)', () => {
  it('refuses a top-up from an account in another currency, writing nothing', async () => {
    const H = await makeHousehold(prisma, 'DOM-012');
    const h = H.householdId;
    const eur = await account(h, 'EUR');
    const card = await mealCard(h, 'BRL');
    const before = await balances(h);
    await expect(
      await refusalOf(
        transactions.createTransfer(h, {
          fromAccountId: eur,
          toAccountId: card,
          amount: '5',
          currency: 'EUR',
          receivedAmount: '30',
          receivedCurrency: 'BRL',
          date: day('2026-11-20'),
          description: 'EUR para BRL',
        }),
      ),
    ).toMatch(/mesma moeda/);
    expect(await balances(h)).toEqual(before);
    expect(await prisma.transaction.count({ where: { householdId: h } })).toBe(0);
  });

  it('keeps accepting the same currency, and exchanges between ordinary accounts', async () => {
    const H = await makeHousehold(prisma, 'DOM-012-OK');
    const h = H.householdId;
    const [eur, brl, otherBrl] = [await account(h, 'EUR'), await account(h, 'BRL'), await account(h, 'BRL')];
    const card = await mealCard(h, 'BRL');
    await transactions.createTransfer(h, {
      fromAccountId: brl,
      toAccountId: card,
      amount: '30',
      currency: 'BRL',
      date: day('2026-11-20'),
      description: 'Carregamento',
    });
    await transactions.createTransfer(h, {
      fromAccountId: eur,
      toAccountId: otherBrl,
      amount: '5',
      currency: 'EUR',
      receivedAmount: '30',
      receivedCurrency: 'BRL',
      date: day('2026-11-20'),
      description: 'Câmbio',
    });
    expect((await balances(h)).find(([id]) => id === card)![1]).toBe('230.000000');
  });
});

describe('a recurrence paid with a meal card is not bank money to pay (DOM-013)', () => {
  it('is listed, and stays out of the calendar and dashboard totals', async () => {
    const H = await makeHousehold(prisma, 'DOM-013');
    const h = H.householdId;
    const today = await householdToday(prisma, h);
    const card = await mealCard(h);
    const bank = await account(h, 'EUR');
    const rule = (name: string, accountId: string, expectedAmount: string) =>
      recurring.create(h, {
        name,
        accountId,
        categoryId: H.expenseCategoryId,
        expectedAmount,
        currency: 'EUR',
        frequency: 'MONTHLY',
        startDate: today,
      });
    await rule('Refeitório', card, '40');
    await rule('Renda', bank, '500');

    const view = await calendar.events(h, { from: today, to: today }, today, { role: 'OWNER', personId: null });
    expect(view.totalsByCurrency).toEqual([{ currency: 'EUR', toPay: '500.000000', withoutAmount: 0 }]);
    expect(view.events.find((e) => e.title === 'Refeitório')).toMatchObject({
      date: formatIso(today),
      amount: '40.000000',
      countsInTotal: false,
      paidWithBenefit: true,
      detail: 'Paga com o cartão alimentação: fora do total a pagar.',
    });

    const { upcoming } = await dashboard.summary(h, { role: 'OWNER', personId: null });
    expect(upcoming.totalByCurrency.EUR).toBe(
      sumAmounts(upcoming.items.filter((i) => i.label === 'Renda').map((i) => i.amount)).toFixed(6),
    );
    // Listed, and never described as part of a card statement.
    expect(upcoming.items.find((i) => i.label === 'Refeitório')).toMatchObject({ amount: '40.000000', includedInStatement: false });
  });

  it('a household never sees the other one recurrences', async () => {
    const A = await makeHousehold(prisma, 'DOM-013-A');
    const B = await makeHousehold(prisma, 'DOM-013-B');
    const today = await householdToday(prisma, A.householdId);
    await recurring.create(A.householdId, {
      name: 'Privada',
      accountId: await mealCard(A.householdId),
      expectedAmount: '40',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
    });
    expect((await calendar.events(B.householdId, { from: today, to: today }, today, { role: 'OWNER', personId: null })).events).toEqual([]);
  });
});
