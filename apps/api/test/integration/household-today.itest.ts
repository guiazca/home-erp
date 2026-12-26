/**
 * "Today" is the civil date of the household's time zone, never the UTC date.
 * The clock is frozen on both sides of midnight. Synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsController } from '../../src/modules/finance/reports/reports.controller';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { BudgetsController } from '../../src/modules/finance/budgets/budgets.controller';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { BenefitCardsController } from '../../src/modules/finance/benefit-cards/benefit-cards.controller';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const rates = new ExchangeRatesService(prisma);
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);
const owner = (householdId: string) => ({
  userId: '00000000-0000-4000-8000-0000000000a1',
  householdId,
  role: 'OWNER',
  sessionId: 'session-owner',
  personId: null,
});
const reports = new ReportsController(new ReportsService(prisma, rates));
const budgets = new BudgetsController(new BudgetsService(prisma));
const recurring = new RecurringService(prisma);
const audit = new ContractAuditService(prisma);
const inbox = new InboxService(prisma, recurring, audit);
const contracts = new ContractsService(prisma);
const benefitService = new BenefitCardsService(prisma, ledger, accounts);
const benefits = new BenefitCardsController(benefitService, audit);
const pairing = new TransferPairingService(prisma, transactions, rates, cards);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});
afterEach(() => {
  vi.useRealTimers();
});

const at = (instant: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
};
/** 22:30 on 30 November in São Paulo; already 1 December in UTC. */
const SP_EVENING = '2026-12-01T01:30:00Z';
/** 01:30 on 1 December in Auckland; still 30 November in UTC. */
const AUCKLAND_NIGHT = '2026-11-30T12:30:00Z';
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world(label: string, timezone = 'America/Sao_Paulo') {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  await prisma.household.update({ where: { id: h }, data: { timezone } });
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const spend = (amount: string, date: string) =>
    transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day(date),
      description: `Compra ${amount}`,
    });
  const rule = async (over: { dayOfMonth: number; toleranceDays?: number }) => {
    const id = newId();
    await prisma.recurringRule.create({
      data: {
        id,
        householdId: h,
        name: `Renda ${id.slice(-6)}`,
        accountId: bank,
        categoryId: H.expenseCategoryId,
        frequency: 'MONTHLY',
        dayOfMonth: over.dayOfMonth,
        toleranceDays: over.toleranceDays ?? 0,
        currency: 'EUR',
        expectedAmount: '100',
        startDate: day('2026-01-01'),
      },
    });
    return id;
  };
  return { ...H, h, bank, spend, rule };
}

describe('month and year by default', () => {
  it('dashboard, reports, budgets and benefit cards open on the household month', async () => {
    const w = await world('TZ-MONTH');
    await w.spend('10', '2026-11-30');
    at(SP_EVENING);
    expect((await dashboard.summary(w.h, owner(w.h))).period).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect((await dashboard.summary(w.h, owner(w.h))).month.expense).toBe('10.000000');
    expect((await reports.monthly(w.h, owner(w.h), {})).expenses).toBe('10.000000');
    expect((await reports.balances(w.h, owner(w.h), {})).accounts.length).toBeGreaterThan(0);
    expect((await budgets.status(w.h, owner(w.h), {})).period.from).toBe('2026-11-01');
    expect((await benefits.report(w.h, owner(w.h), {})).period.from).toBe('2026-11-01');
    const exported = await reports.exportTransactionsJson(w.h, owner(w.h), {});
    expect([exported.from, exported.to]).toEqual(['2026-11-01', '2026-11-30']);
  });

  it('east of UTC the new month starts earlier', async () => {
    const w = await world('TZ-EAST', 'Pacific/Auckland');
    at(AUCKLAND_NIGHT);
    expect((await dashboard.summary(w.h, owner(w.h))).period.from).toBe('2026-12-01');
    expect((await budgets.status(w.h, owner(w.h), {})).period.from).toBe('2026-12-01');
  });

  it('the annual report keeps the old year until midnight at home', async () => {
    const w = await world('TZ-YEAR');
    at('2027-01-01T01:30:00Z');
    expect((await reports.annual(w.h, owner(w.h), {})).year).toBe(2026);
    expect(await reports.exportAnnual(w.h, owner(w.h), {})).toContain('month,2026-01');
  });

  it('an explicit month is respected as given', async () => {
    const w = await world('TZ-EXPLICIT');
    at(SP_EVENING);
    expect((await budgets.status(w.h, owner(w.h), { month: '2026-12-15' })).period.from).toBe('2026-12-01');
  });
});

describe('what is due today is still today', () => {
  it('the dashboard lists a commitment due today', async () => {
    const w = await world('TZ-DUE');
    const id = await w.rule({ dayOfMonth: 30 });
    await prisma.expectedCharge.create({
      data: { id: newId(), ruleId: id, dueDate: day('2026-11-30'), expectedAmount: '100', currency: 'EUR', status: 'EXPECTED' },
    });
    at(SP_EVENING);
    const items = (await dashboard.summary(w.h, owner(w.h))).upcoming.items;
    // Exact: one commitment, with its amount and currency, on the household's civil day.
    expect(items.filter((i) => i.dueDate === '2026-11-30')).toEqual([
      expect.objectContaining({ amount: '100.000000', currency: 'EUR', includedInStatement: false }),
    ]);
  });

  it('recurring charges include today, in the household’s calendar', async () => {
    const w = await world('TZ-GEN');
    const id = await w.rule({ dayOfMonth: 30 });
    at(SP_EVENING);
    await recurring.generateCharges(w.h, id, 2);
    const dates = (await prisma.expectedCharge.findMany({ where: { ruleId: id }, orderBy: { dueDate: 'asc' } })).map((c) =>
      c.dueDate.toISOString().slice(0, 10),
    );
    expect(dates[0]).toBe('2026-11-30');
  });

  it('a charge is not missing while its last day is still running at home', async () => {
    const w = await world('TZ-MISSING');
    const id = await w.rule({ dayOfMonth: 30, toleranceDays: 0 });
    await prisma.expectedCharge.create({
      data: { id: newId(), ruleId: id, dueDate: day('2026-11-30'), expectedAmount: '100', currency: 'EUR', status: 'EXPECTED' },
    });
    at(SP_EVENING);
    expect(await recurring.detectMissingCharges(w.h)).toBe(0);
    at('2026-12-01T12:00:00Z');
    expect(await recurring.detectMissingCharges(w.h)).toBe(1);
  });

  it('a snoozed alert comes back on its day, not the evening before', async () => {
    const w = await world('TZ-SNOOZE');
    await prisma.reviewItem.create({
      data: {
        id: newId(),
        householdId: w.h,
        kind: 'DISCREPANCY',
        severity: 'LOW',
        title: 'Alerta ficticio',
        description: 'x',
        status: 'SNOOZED',
        snoozedUntil: day('2026-12-01'),
      },
    });
    at(SP_EVENING);
    expect((await inbox.list(w.h, owner(w.h))).items).toHaveLength(0);
    expect((await inbox.counts(w.h, owner(w.h))).open).toBe(0);
    at('2026-12-01T12:00:00Z');
    expect((await inbox.list(w.h, owner(w.h))).items).toHaveLength(1);
  });

  it('a discount that ends today still applies today', async () => {
    const w = await world('TZ-PROMO');
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: w.h, name: `Fornecedor ${providerId.slice(-6)}` } });
    await prisma.contract.create({
      data: {
        id: newId(),
        householdId: w.h,
        providerId,
        name: 'Internet',
        contractedAmount: '50',
        discountAmount: '10',
        promoEndsOn: day('2026-11-30'),
        currency: 'EUR',
        startDate: day('2026-01-01'),
      },
    });
    at(SP_EVENING);
    expect((await contracts.list(w.h))[0]!.expectedToday).toBe('40.000000');
  });
});

describe('dates the server fills in', () => {
  it('opening balances of new accounts, cards and benefit cards carry the household date', async () => {
    const w = await world('TZ-OPEN');
    at(SP_EVENING);
    const account = (await accounts.create(w.h, { name: 'Nova', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const meal = (await benefitService.create(w.h, { name: 'Refeição', currency: 'EUR' })).id;
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
    const rows = await prisma.financialAccount.findMany({ where: { id: { in: [account, cardAccount, meal] } } });
    expect(rows.map((r) => r.openingBalanceDate.toISOString().slice(0, 10))).toEqual(['2026-11-30', '2026-11-30', '2026-11-30']);
  });

  it('transfer suggestions look back from the household date', async () => {
    const w = await world('TZ-PAIR', 'Pacific/Auckland');
    const other = (
      await accounts.create(w.h, {
        name: `Outra ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    await w.spend('75', '2026-12-01');
    await transactions.createIncome(w.h, {
      accountId: other,
      categoryId: w.incomeCategoryId,
      amount: '75',
      currency: 'EUR',
      date: day('2026-12-01'),
      description: 'Entrada',
    });
    at(AUCKLAND_NIGHT);
    expect((await pairing.candidates(w.h, owner(w.h))).candidates).toHaveLength(1);
  });
});
