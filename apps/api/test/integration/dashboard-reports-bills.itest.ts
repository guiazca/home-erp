import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
const bills = new BillsService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const account = (householdId: string, currency: string, openingBalance: string) =>
  accounts.create(householdId, {
    name: `Conta ${currency} ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency,
    openingBalance,
    openingBalanceDate: day('2026-01-01'),
  });

describe('dashboard month flows', () => {
  it('never adds BRL to EUR: totals are per currency and the base figures hold only base currency', async () => {
    const H = await makeHousehold(prisma, 'DASH-CUR');
    const eur = await account(H.householdId, 'EUR', '1000');
    const brl = await account(H.householdId, 'BRL', '5000');
    const base = { date: day('2026-11-10'), categoryId: H.expenseCategoryId };
    await transactions.createExpense(H.householdId, { ...base, accountId: eur.id, amount: '40.00', currency: 'EUR', description: 'EUR' });
    await transactions.createExpense(H.householdId, { ...base, accountId: brl.id, amount: '300.00', currency: 'BRL', description: 'BRL' });
    await transactions.createIncome(H.householdId, {
      accountId: brl.id,
      categoryId: H.incomeCategoryId,
      amount: '1000.00',
      currency: 'BRL',
      date: day('2026-11-11'),
      description: 'Receita BRL',
    });

    const { month } = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'));

    expect(month.expense).toBe('40.000000');
    expect(month.income).toBe('0.000000');
    expect(month.byCurrency).toEqual([
      { currency: 'BRL', income: '1000.000000', expense: '300.000000', grossExpense: '300.000000', refunds: '0.000000', net: '700.000000' },
      { currency: 'EUR', income: '0.000000', expense: '40.000000', grossExpense: '40.000000', refunds: '0.000000', net: '-40.000000' },
    ]);
  });
});

describe('dashboard upcoming commitments', () => {
  it('does not count a card installment twice (inside its statement and on its own)', async () => {
    const H = await makeHousehold(prisma, 'DASH-UP');
    const card = await cards.create(H.householdId, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(H.householdId, {
      cardId: card.id,
      categoryId: H.expenseCategoryId,
      totalAmount: '300.00',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'Compra parcelada',
    });

    const { upcoming } = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'));

    expect(upcoming.totalByCurrency).toEqual({ EUR: '100.000000' });
    // The installment stays visible, flagged as part of the statement.
    const installment = upcoming.items.find((i) => i.kind === 'INSTALLMENT');
    expect(installment).toMatchObject({ includedInStatement: true, amount: '100.000000' });
  });
});

describe('balances report', () => {
  it('includes opening balances, so it agrees with the account list', async () => {
    const H = await makeHousehold(prisma, 'REP-OPEN');
    const eur = await account(H.householdId, 'EUR', '1000');
    const idle = await account(H.householdId, 'EUR', '250');
    const brl = await account(H.householdId, 'BRL', '500');
    await transactions.createExpense(H.householdId, {
      accountId: eur.id,
      categoryId: H.expenseCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'x',
    });

    const report = await reports.balances(H.householdId, day('2026-11-15'), { role: 'OWNER', personId: null });
    const listed = await accounts.listWithBalances(H.householdId, { role: 'OWNER', personId: null });

    const balanceOf = (id: string) => report.accounts.find((a) => a.accountId === id)?.balance;
    for (const a of [eur, idle, brl]) {
      expect(balanceOf(a.id)).toBe(listed.find((l) => l.id === a.id)!.balance);
    }
    expect(report.netWorth).toBe('1150.000000');
    expect(report.byCurrency).toContainEqual({ currency: 'BRL', balance: '500.000000' });
    expect(report.unconvertedCount).toBe(1); // the BRL opening balance has no base value
  });

  it('leaves out an account opened after the reported month that has no movements until then', async () => {
    const H = await makeHousehold(prisma, 'REP-LATER');
    await accounts.create(H.householdId, {
      name: 'Nova',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '999',
      openingBalanceDate: day('2026-11-01'),
    });

    const report = await reports.balances(H.householdId, day('2026-09-15'), { role: 'OWNER', personId: null });

    expect(report.accounts).toHaveLength(0);
    expect(report.netWorth).toBe('0.000000');
  });

  it('never includes accounts of another household', async () => {
    const A = await makeHousehold(prisma, 'REP-ISO-A');
    const B = await makeHousehold(prisma, 'REP-ISO-B');
    await account(A.householdId, 'EUR', '100');
    await account(B.householdId, 'EUR', '777');

    const report = await reports.balances(A.householdId, day('2026-11-15'), { role: 'OWNER', personId: null });

    expect(report.netWorth).toBe('100.000000');
  });
});

describe('service bills', () => {
  async function setup(label: string) {
    const H = await makeHousehold(prisma, label);
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: H.householdId, name: 'Luz' } });
    return { ...H, providerId };
  }
  const contractFor = async (householdId: string, providerId: string) => {
    const id = newId();
    await prisma.contract.create({
      data: { id, householdId, providerId, name: 'Contrato', currency: 'EUR', startDate: day('2026-01-01') },
    });
    return id;
  };
  const bill = (
    h: { householdId: string; providerId: string },
    month: string,
    total: string,
    extra: { currency?: string; contractId?: string } = {},
  ) =>
    bills.create(h.householdId, {
      providerId: h.providerId,
      periodStart: day(`2026-${month}-01`),
      periodEnd: day(`2026-${month}-28`),
      issueDate: day(`2026-${month}-28`),
      dueDate: day(`2026-${month}-28`),
      totalAmount: total,
      currency: extra.currency ?? 'EUR',
      contractId: extra.contractId,
    });

  it('rejects an inverted period with a client error, not a database failure', async () => {
    const H = await setup('BILL-DATES');
    await expect(
      bills.create(H.householdId, {
        providerId: H.providerId,
        periodStart: day('2026-10-28'),
        periodEnd: day('2026-10-01'),
        issueDate: day('2026-10-29'),
        dueDate: day('2026-10-29'),
        totalAmount: '10',
        currency: 'EUR',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a contract of another household and writes nothing', async () => {
    const A = await setup('BILL-ISO-A');
    const B = await setup('BILL-ISO-B');
    const foreign = await contractFor(B.householdId, B.providerId);

    await expect(bill(A, '10', '10', { contractId: foreign })).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.bill.count({ where: { householdId: A.householdId } })).toBe(0);
    expect(await prisma.bill.count({ where: { contractId: foreign } })).toBe(0);
  });

  it('refuses a contract that belongs to another provider or uses another currency', async () => {
    const H = await setup('BILL-PROV');
    const otherProvider = newId();
    await prisma.provider.create({ data: { id: otherProvider, householdId: H.householdId, name: 'Água' } });

    await expect(bill(H, '10', '10', { contractId: await contractFor(H.householdId, otherProvider) })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      bill(H, '10', '10', { currency: 'BRL', contractId: await contractFor(H.householdId, H.providerId) }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never compares bills in different currencies', async () => {
    const H = await setup('BILL-FX');
    await bill(H, '08', '100.00');
    await bill(H, '09', '600.00', { currency: 'BRL' });
    const current = await bill(H, '10', '110.00');

    const comparison = await bills.compareBills(H.householdId, current.id);

    expect(comparison.totalDelta).toBe('10.000000');
  });

  it('refuses an explicit previous bill in another currency or from another provider', async () => {
    const H = await setup('BILL-PREV');
    const brl = await bill(H, '09', '600.00', { currency: 'BRL' });
    const current = await bill(H, '10', '110.00');

    await expect(bills.compareBills(H.householdId, current.id, brl.id)).rejects.toBeInstanceOf(BadRequestException);
    await expect(bills.compareBills(H.householdId, current.id, newId())).rejects.toBeInstanceOf(NotFoundException);
  });

  it('analyses a bill idempotently: repeated and concurrent calls raise one alert', async () => {
    const H = await setup('BILL-IDEM');
    await bill(H, '09', '40.00');
    const current = await bill(H, '10', '80.00');

    const results = await Promise.all([1, 2, 3, 4].map(() => bills.analyseBill(H.householdId, current.id)));
    await bills.analyseBill(H.householdId, current.id);

    // Only the call that raised the alert reports it (FIN-15); the others report nothing new.
    expect(results.reduce((sum, r) => sum + r.discrepancies, 0)).toBe(1);
    expect(await prisma.discrepancy.count({ where: { billId: current.id } })).toBe(1);
    expect(await prisma.reviewItem.count({ where: { householdId: H.householdId, subjectId: current.id } })).toBe(1);
  });
});

describe('dashboard monthly trend', () => {
  it('covers six months oldest first, per currency, and never reads another household', async () => {
    const H = await makeHousehold(prisma, 'DASH-TREND');
    const Other = await makeHousehold(prisma, 'DASH-TREND-OTHER');
    const eur = await account(H.householdId, 'EUR', '1000');
    const brl = await account(H.householdId, 'BRL', '5000');
    const otherEur = await account(Other.householdId, 'EUR', '1000');

    // Inside the window (June..November 2026).
    await transactions.createIncome(H.householdId, {
      accountId: brl.id,
      categoryId: H.incomeCategoryId,
      amount: '1000.00',
      currency: 'BRL',
      date: day('2026-06-10'),
      description: 'Receita BRL junho',
    });
    await transactions.createExpense(H.householdId, {
      accountId: eur.id,
      categoryId: H.expenseCategoryId,
      amount: '40.00',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'Despesa EUR novembro',
    });
    // Outside the window: May must not appear.
    await transactions.createExpense(H.householdId, {
      accountId: eur.id,
      categoryId: H.expenseCategoryId,
      amount: '777.00',
      currency: 'EUR',
      date: day('2026-05-10'),
      description: 'Despesa fora da janela',
    });
    // Another household, same month: must never count here.
    await transactions.createExpense(Other.householdId, {
      accountId: otherEur.id,
      categoryId: Other.expenseCategoryId,
      amount: '999.00',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Despesa de outro household',
    });

    const { monthlyTrend } = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'));

    expect(monthlyTrend.map((m) => m.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(monthlyTrend[0]!.byCurrency).toEqual([{ currency: 'BRL', income: '1000.000000', expense: '0.000000' }]);
    expect(monthlyTrend[5]!.byCurrency).toEqual([{ currency: 'EUR', income: '0.000000', expense: '40.000000' }]);
    for (const empty of monthlyTrend.slice(1, 5)) expect(empty.byCurrency).toEqual([]);
  });
});
