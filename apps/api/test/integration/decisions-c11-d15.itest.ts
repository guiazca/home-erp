/** Decisions C11 (no transfer out of a card) and D15 (transfer fees are spending). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
const budgets = new BudgetsService(prisma);
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOV = day('2026-11-15');

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const person = async (name: string) =>
    (await prisma.person.create({ data: { id: newId(), householdId: h, displayName: `${name} ${newId().slice(-6)}` } })).id;
  const [ana, rui] = [await person('Ana'), await person('Rui')];
  const account = async (holderPersonId: string, currency = 'EUR') =>
    (
      await accounts.create(h, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance: '1000',
        openingBalanceDate: day('2026-01-01'),
        holderPersonId,
      })
    ).id;
  const from = await account(ana);
  const to = await account(rui);
  return { ...H, h, ana, rui, from, to, account };
}

describe('money never leaves a credit card by a transfer (C11)', () => {
  it('refuses it for a card, and for an account of card type without one, writing nothing', async () => {
    const w = await world('C11');
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
    // The API no longer creates one (FIN-009); older data can still hold it.
    const bare = newId();
    await prisma.financialAccount.create({
      data: {
        id: bare,
        householdId: w.h,
        name: 'Cartão antigo',
        kind: 'LIABILITY',
        type: 'CREDIT_CARD',
        currency: 'EUR',
        openingBalance: 0,
        openingBalanceDate: day('2026-01-01'),
      },
    });
    for (const source of [cardAccount, bare]) {
      await expect(
        await refusalOf(
          transactions.createTransfer(w.h, {
            fromAccountId: source,
            toAccountId: w.to,
            amount: '10',
            currency: 'EUR',
            date: day('2026-11-10'),
            description: 'adiantamento',
          }),
        ),
      ).toMatch(/partir de um cartão de crédito/);
    }
    expect(await prisma.transaction.count({ where: { householdId: w.h } })).toBe(0);
  });
});

describe('a transfer fee is spending, once, everywhere (D15)', () => {
  it('dashboard, monthly and annual reports, budget, person view and exports agree', async () => {
    const w = await world('D15');
    await budgets.setLimit(w.h, { month: NOV, categoryId: w.expenseCategoryId, currency: 'EUR', plannedAmount: '100' });
    await transactions.createExpense(w.h, {
      accountId: w.from,
      categoryId: w.expenseCategoryId,
      amount: '20',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Despesa',
    });
    await transactions.createTransfer(w.h, {
      fromAccountId: w.from,
      toAccountId: w.to,
      amount: '300',
      currency: 'EUR',
      feeAmount: '2.50',
      feeCategoryId: w.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Com tarifa',
    });
    await transactions.createTransfer(w.h, {
      fromAccountId: w.to,
      toAccountId: w.from,
      amount: '5',
      currency: 'EUR',
      date: day('2026-11-11'),
      description: 'Sem tarifa',
    });

    const month = await reports.monthly(w.h, NOV, { role: 'OWNER', personId: null });
    expect([month.income, month.expenses, month.grossExpenses]).toEqual(['0.000000', '22.500000', '22.500000']);
    expect(month.expensesByCategory.map((c) => c.total)).toEqual(['22.500000']);
    const annual = await reports.annual(w.h, 2026, { role: 'OWNER', personId: null });
    expect(annual.months.find((m) => m.month === 11)!.expenses).toBe('22.500000');
    const home = await dashboard.summary(w.h, { role: 'OWNER', personId: null }, NOV);
    expect([home.month.expense, home.topCategories[0]!.amount]).toEqual(['22.500000', '22.500000']);
    const status = await budgets.status(w.h, NOV, { role: 'OWNER', personId: null });
    expect(status.byCurrency[0]!.lines[0]!.spent).toBe('22.500000');

    // The fee belongs to who paid it, never also to who received the transfer.
    expect((await reports.monthly(w.h, NOV, { role: 'OWNER', personId: null }, w.ana)).expenses).toBe('22.500000');
    expect((await reports.monthly(w.h, NOV, { role: 'OWNER', personId: null }, w.rui)).expenses).toBe('0.000000');

    const csv = (
      await reports.exportTransactionsCsv(w.h, day('2026-11-01'), day('2026-11-30'), { mode: 'simple' }, { role: 'OWNER', personId: null })
    ).split('\r\n');
    expect(await reports.exportAnnualCsv(w.h, 2026, { role: 'OWNER', personId: null })).toContain('month,2026-11,EUR,0.000000,22.500000');
    expect(csv[0]).toMatch(/fee_amount,fee_category$/);
    expect(csv.find((line) => line.includes('Com tarifa'))).toMatch(/,,-300\.000000,EUR,[^,]+,300\.000000,EUR,2\.500000,/);
    expect(csv.find((line) => line.includes('Sem tarifa'))).toMatch(/,,$/);
  });

  it('between currencies the fee stays in the currency it was paid in', async () => {
    const w = await world('D15-FX');
    const brl = await w.account(w.rui, 'BRL');
    await transactions.createTransfer(w.h, {
      fromAccountId: w.from,
      toAccountId: brl,
      amount: '100',
      currency: 'EUR',
      receivedAmount: '600',
      receivedCurrency: 'BRL',
      feeAmount: '4',
      feeCategoryId: w.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Câmbio',
    });
    const month = await reports.monthly(w.h, NOV, { role: 'OWNER', personId: null });
    expect(month.byCurrency.map((c) => [c.currency, c.expenses])).toEqual([['EUR', '4.000000']]);
    expect((await reports.monthly(w.h, NOV, { role: 'OWNER', personId: null }, w.rui)).byCurrency).toEqual([]);
  });
});
