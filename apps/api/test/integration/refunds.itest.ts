/**
 * Refund links (ADR-0019) against a real PostgreSQL. Synthetic data only.
 *
 * Scenario ids follow docs/plans/10-reembolsos-desenho.md, section 7. R4 changed
 * with decision 3A: one credit may be split over several expenses.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { RefundsService } from '../../src/modules/finance/refunds/refunds.service';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { FilesystemStorage } from '../../src/platform/storage/filesystem-storage';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const refunds = new RefundsService(prisma);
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
const imports = new ImportsService(prisma, ledger, new FilesystemStorage(mkdtempSync(join(tmpdir(), 'refunds-it-'))), cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const OCT = day('2026-10-15');
const NOV = day('2026-11-15');

/** A household with one bank account and helpers to move money in it. */
async function world(label: string, currency = 'EUR') {
  const H = await makeHousehold(prisma, label);
  const account = async (over: { currency?: string; holderPersonId?: string } = {}) =>
    (
      await accounts.create(H.householdId, {
        name: `Banco ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: over.currency ?? currency,
        openingBalance: '1000',
        openingBalanceDate: day('2026-01-01'),
        holderPersonId: over.holderPersonId,
      })
    ).id;
  const bank = await account();
  const h = H.householdId;
  const spend = async (
    amount: string,
    date = '2026-11-02',
    over: { accountId?: string; currency?: string; categoryId?: string; description?: string } = {},
  ) =>
    (
      await transactions.createExpense(h, {
        accountId: over.accountId ?? bank,
        categoryId: over.categoryId ?? H.expenseCategoryId,
        amount,
        currency: over.currency ?? currency,
        date: day(date),
        description: over.description ?? `Compra ${amount}`,
      })
    ).id;
  const receive = async (amount: string, date = '2026-11-10', over: { accountId?: string; currency?: string; description?: string } = {}) =>
    (
      await transactions.createIncome(h, {
        accountId: over.accountId ?? bank,
        categoryId: H.incomeCategoryId,
        amount,
        currency: over.currency ?? currency,
        date: day(date),
        description: over.description ?? `Entrada ${amount}`,
      })
    ).id;
  const link = (credit: string, ...allocations: [string, string][]) =>
    refunds.link(h, {
      creditTransactionId: credit,
      allocations: allocations.map(([expenseTransactionId, amount]) => ({ expenseTransactionId, amount })),
    });
  return { ...H, h, bank, account, spend, receive, link };
}

const monthly = (h: string, month = NOV, person?: string) => reports.monthly(h, month, { role: 'OWNER', personId: null }, person);
const eur = async (h: string, month = NOV) => {
  const c = (await monthly(h, month)).byCurrency.find((x) => x.currency === 'EUR')!;
  return { income: c.income, gross: c.grossExpenses, refunds: c.refunds, net: c.expenses };
};
const activeLinks = (h: string) => prisma.refundLink.findMany({ where: { householdId: h, unlinkedAt: null } });
const activeSum = async (h: string) => sumAmounts((await activeLinks(h)).map((l) => l.amount)).toFixed(2);
const balances = async (h: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).map((a) => [a.id, a.balance]).sort();
const ok = (results: PromiseSettledResult<unknown>[]) => results.filter((r) => r.status === 'fulfilled').length;
/** Every refusal in a race must be a business answer, never a crash or deadlock. */
const expectCleanRefusals = (results: PromiseSettledResult<unknown>[]) => {
  for (const r of results) {
    if (r.status === 'rejected') {
      expect(r.reason).toSatisfy((e: unknown) => e instanceof BadRequestException || e instanceof ConflictException, String(r.reason));
    }
  }
};

/** Everything in the ledger, so that "the originals are intact" can be compared. */
async function ledgerSnapshot(h: string) {
  const rows = await prisma.transaction.findMany({
    where: { householdId: h },
    orderBy: { id: 'asc' },
    include: { postings: { orderBy: { id: 'asc' } } },
  });
  const categories = await prisma.category.findMany({ where: { householdId: h }, orderBy: { id: 'asc' } });
  const statements = await prisma.cardStatement.findMany({ where: { card: { householdId: h } }, orderBy: { id: 'asc' } });
  return JSON.stringify({ rows, categories, statements });
}

describe('refund links: rules', () => {
  it('R1 linking a credit to an expense lowers the net expense and keeps gross and refund visible', async () => {
    const w = await world('REF-R1');
    const coat = await w.spend('100');
    const back = await w.receive('100');
    expect(await eur(w.h)).toEqual({ income: '100.000000', gross: '100.000000', refunds: '0.000000', net: '100.000000' });
    await w.link(back, [coat, '100']);
    expect(await eur(w.h)).toEqual({ income: '0.000000', gross: '100.000000', refunds: '100.000000', net: '0.000000' });
    expect(await refunds.detail(w.h, coat, { role: 'OWNER', personId: null })).toMatchObject({
      role: 'EXPENSE',
      gross: '100.000000',
      refunded: '100.000000',
      net: '0.000000',
    });
    expect(await refunds.detail(w.h, back, { role: 'OWNER', personId: null })).toMatchObject({
      role: 'CREDIT',
      received: '100.000000',
      linked: '100.000000',
      unidentified: '0.000000',
      linkable: false,
    });
  });

  it('R2 partial and multiple refunds sum to at most the gross; the one that would exceed it is refused', async () => {
    const w = await world('REF-R2');
    const purchase = await w.spend('100');
    await w.link(await w.receive('30'), [purchase, '30']);
    await w.link(await w.receive('45.50'), [purchase, '45.50']);
    const third = await w.receive('30');
    await expect(await refusalOf(w.link(third, [purchase, '24.51']))).toMatch(/elegível/);
    await w.link(third, [purchase, '24.50']);
    expect(await refunds.detail(w.h, purchase, { role: 'OWNER', personId: null })).toMatchObject({
      refunded: '100.000000',
      net: '0.000000',
    });
    // What did not fit stays unidentified income (decision 2A).
    expect(await refunds.detail(w.h, third, { role: 'OWNER', personId: null })).toMatchObject({ unidentified: '5.500000' });
    expect((await eur(w.h)).income).toBe('5.500000');
    await expect(await refusalOf(w.link(third, [await w.spend('10'), '5.51']))).toMatch(/falta identificar/);
  });

  it('R3 two simultaneous links that together exceed the gross: exactly one succeeds, no 5xx', async () => {
    for (let round = 0; round < 5; round++) {
      const w = await world('REF-R3');
      const purchase = await w.spend('100');
      const [a, b] = [await w.receive('70'), await w.receive('70')];
      const results = await Promise.allSettled([w.link(a, [purchase, '70']), w.link(b, [purchase, '70'])]);
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      expect(await activeSum(w.h)).toBe('70.00');
    }
  });

  it('R4 the same money is never used twice: a credit splits up to what was received, a pair links once', async () => {
    const w = await world('REF-R4');
    const [first, second, third] = [await w.spend('100'), await w.spend('100'), await w.spend('100')];
    const back = await w.receive('150');
    await w.link(back, [first, '100']);
    await w.link(back, [second, '40']);
    await expect(await refusalOf(w.link(back, [third, '10.01']))).toMatch(/falta identificar/);
    await expect(w.link(back, [second, '5'])).rejects.toBeInstanceOf(ConflictException);
    await expect(await refusalOf(w.link(back, [third, '5'], [third, '5']))).toMatch(/mais do que uma vez/);
    expect(await activeSum(w.h)).toBe('140.00');
  });

  it('R5 different currencies are refused; EUR and BRL never mix', async () => {
    const w = await world('REF-R5');
    const reais = await w.account({ currency: 'BRL' });
    const inBrl = await w.spend('100', '2026-11-02', { accountId: reais, currency: 'BRL' });
    const inEur = await w.spend('100');
    const back = await w.receive('100');
    await expect(await refusalOf(w.link(back, [inBrl, '100']))).toMatch(/moedas diferentes/);
    // One bad line refuses the whole distribution.
    await expect(w.link(back, [inEur, '50'], [inBrl, '50'])).rejects.toBeInstanceOf(BadRequestException);
    expect(await activeLinks(w.h)).toHaveLength(0);
    const brlCredit = await w.receive('100', '2026-11-10', { accountId: reais, currency: 'BRL' });
    await w.link(brlCredit, [inBrl, '100']);
    const report = await monthly(w.h);
    expect(report.byCurrency.map((c) => [c.currency, c.income, c.refunds])).toEqual([
      ['BRL', '0.000000', '100.000000'],
      ['EUR', '100.000000', '0.000000'],
    ]);
  });

  it('R6 wrong kinds and cancelled movements are refused; a refunded expense cannot be cancelled', async () => {
    const w = await world('REF-R6');
    const purchase = await w.spend('50');
    const back = await w.receive('50');
    const other = await w.account();
    const { id: transfer } = await transactions.createTransfer(w.h, {
      fromAccountId: w.bank,
      toAccountId: other,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Entre contas',
    });
    await expect(await refusalOf(w.link(purchase, [await w.spend('50'), '10']))).toMatch(/receita/);
    await expect(await refusalOf(w.link(back, [transfer, '10']))).toMatch(/despesa/);
    await expect(await refusalOf(w.link(back, [await w.receive('10'), '10']))).toMatch(/despesa/);
    await expect(await refusalOf(w.link(back, [back, '10']))).toMatch(/si próprio/);
    await expect(await refusalOf(w.link(back, [purchase, '0']))).toMatch(/maior do que zero/);

    const gone = await w.spend('20');
    await transactions.cancel(w.h, gone, 'engano');
    await expect(await refusalOf(w.link(back, [gone, '20']))).toMatch(/não está ativa/);
    const goneCredit = await w.receive('20');
    await transactions.cancel(w.h, goneCredit, 'engano');
    await expect(await refusalOf(w.link(goneCredit, [purchase, '20']))).toMatch(/não está ativa/);

    await w.link(back, [purchase, '50']);
    await expect(await refusalOf(transactions.cancel(w.h, purchase, 'engano'))).toMatch(/reembolsos ligados/);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: purchase } })).status).toBe('CLEARED');
  });

  it('R6b cancelling a linked credit undoes its links, with the reason and one audit event each', async () => {
    const w = await world('REF-R6B');
    const [a, b] = [await w.spend('30'), await w.spend('20')];
    const back = await w.receive('50');
    await w.link(back, [a, '30'], [b, '20']);
    await transactions.cancel(w.h, back, 'lançado em duplicado');
    expect(await activeLinks(w.h)).toHaveLength(0);
    const rows = await prisma.refundLink.findMany({ where: { householdId: w.h } });
    expect(rows.map((r) => r.unlinkReason)).toEqual(['Crédito anulado: lançado em duplicado', 'Crédito anulado: lançado em duplicado']);
    expect(await prisma.auditEvent.count({ where: { householdId: w.h, action: 'refund.unlinked' } })).toBe(2);
    expect(await refunds.detail(w.h, a, { role: 'OWNER', personId: null })).toMatchObject({ refunded: '0.000000', net: '30.000000' });
    await transactions.cancel(w.h, a, 'agora já se pode');
  });

  it('R7 unlinking preserves the row (moment, reason, actor), recalculates, and allows linking again', async () => {
    const w = await world('REF-R7');
    const actor = newId();
    const purchase = await w.spend('80');
    const back = await w.receive('80');
    const { linkIds } = await w.link(back, [purchase, '80']);
    await expect(await refusalOf(refunds.unlink(w.h, linkIds[0]!, '   ', actor))).toMatch(/motivo/);
    await refunds.unlink(w.h, linkIds[0]!, 'ligado à compra errada', actor);
    await expect(await refusalOf(refunds.unlink(w.h, linkIds[0]!, 'outra vez', actor))).toMatch(/já foi desfeita/);
    const row = await prisma.refundLink.findUniqueOrThrow({ where: { id: linkIds[0]! } });
    expect([row.unlinkReason, row.unlinkedByUserId, row.unlinkedAt === null]).toEqual(['ligado à compra errada', actor, false]);
    expect(await eur(w.h)).toEqual({ income: '80.000000', gross: '80.000000', refunds: '0.000000', net: '80.000000' });
    await w.link(back, [purchase, '60']);
    const history = (await refunds.detail(w.h, purchase, { role: 'OWNER', personId: null })).links;
    expect(history.map((l) => [l.amount, l.active])).toEqual([
      ['80.000000', false],
      ['60.000000', true],
    ]);
    // Once everything is undone the list still says there is history to look at.
    const listed = async () => (await transactions.list(w.h, { role: 'OWNER', personId: null }, {})).items.find((t) => t.id === purchase)!;
    expect(await listed()).toMatchObject({ refundLinked: '60.000000', refundHistory: true });
    await refunds.unlink(w.h, history[1]!.id, 'outro engano');
    expect(await listed()).toMatchObject({ refundLinked: '0.000000', refundHistory: true });
    expect((await transactions.list(w.h, { role: 'OWNER', personId: null }, {})).items.find((t) => t.id === back)).toMatchObject({
      refundHistory: true,
    });
  });
});

describe('refund links: existing behaviour must not change', () => {
  it('H1 an unidentified credit stays income; asking for candidates links nothing', async () => {
    const w = await world('REF-H1');
    const purchase = await w.spend('40', '2026-11-02', { description: 'Sapatos' });
    const back = await w.receive('40', '2026-11-10', { description: 'Devolução Sapatos' });
    const found = await refunds.candidates(w.h, back, { role: 'OWNER', personId: null });
    expect(found.items[0]).toMatchObject({ transactionId: purchase, eligible: '40.000000' });
    expect(found.items[0]!.reasons).toContain('mesmo valor');
    await monthly(w.h);
    await dashboard.summary(w.h, { role: 'OWNER', personId: null }, NOV);
    expect(await prisma.refundLink.count({ where: { householdId: w.h } })).toBe(0);
    expect((await eur(w.h)).income).toBe('40.000000');
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: back } })).kind).toBe('INCOME');
  });

  it('H2 a CSV import and its confirmation work as before; an imported credit can be linked afterwards', async () => {
    const w = await world('REF-H2');
    const purchase = await w.spend('25');
    const batch = await imports.createBatch(w.h, {
      accountId: w.bank,
      filename: 'extrato.csv',
      content: 'Data;Descricao;Montante\n10-11-2026;ESTORNO FICTICIO;25,00',
      mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
    });
    const result = await imports.confirm(w.h, batch.batchId, [{ recordId: batch.records[0]!.id, categoryId: w.incomeCategoryId }]);
    expect(result.imported).toBe(1);
    const imported = await prisma.transaction.findFirstOrThrow({ where: { householdId: w.h, kind: 'INCOME' } });
    expect(await prisma.refundLink.count({ where: { householdId: w.h } })).toBe(0);
    await w.link(imported.id, [purchase, '25']);
    expect(await eur(w.h)).toEqual({ income: '0.000000', gross: '25.000000', refunds: '25.000000', net: '0.000000' });
  });

  it('H3 and H4 linking and unlinking change no transaction, posting, category, statement or balance', async () => {
    const w = await world('REF-H3');
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const onCard = (
      await transactions.createExpense(w.h, {
        cardId: card,
        categoryId: w.expenseCategoryId,
        amount: '60',
        currency: 'EUR',
        date: day('2026-11-04'),
        description: 'No cartão',
      })
    ).id;
    const back = await w.receive('60');
    const before = await ledgerSnapshot(w.h);
    const balanceBefore = await balances(w.h);
    expect(before.length).toBeGreaterThan(500);
    const { linkIds } = await w.link(back, [onCard, '60']);
    expect(await ledgerSnapshot(w.h)).toBe(before);
    expect(await balances(w.h)).toEqual(balanceBefore);
    await refunds.unlink(w.h, linkIds[0]!, 'teste');
    expect(await ledgerSnapshot(w.h)).toBe(before);
    expect(await balances(w.h)).toEqual(balanceBefore);
  });
});

describe('refund links: analysis', () => {
  it('A1 monthly report: income without the linked part; gross, refunds and net per category and currency', async () => {
    const w = await world('REF-A1');
    const clothes = newId();
    await prisma.category.create({ data: { id: clothes, householdId: w.h, name: 'Roupa', type: 'EXPENSE' } });
    const coat = await w.spend('100', '2026-11-02', { categoryId: clothes });
    await w.spend('30');
    await w.receive('2000', '2026-11-01');
    await w.link(await w.receive('55'), [coat, '50']);
    const report = await monthly(w.h);
    expect([report.income, report.grossExpenses, report.refunds, report.expenses, report.net]).toEqual([
      '2005.000000',
      '130.000000',
      '50.000000',
      '80.000000',
      '1925.000000',
    ]);
    expect(report.expensesByCategory.find((c) => c.categoryId === clothes)).toMatchObject({
      gross: '100.000000',
      refunds: '50.000000',
      total: '50.000000',
    });
    const summary = await dashboard.summary(w.h, { role: 'OWNER', personId: null }, NOV);
    expect(summary.month).toMatchObject({ income: '2005.000000', grossExpense: '130.000000', refunds: '50.000000', expense: '80.000000' });
    expect(summary.topCategories.find((c) => c.categoryId === clothes)!.amount).toBe('50.000000');
    const balance = await reports.balances(w.h, NOV, { role: 'OWNER', personId: null });
    expect(balance.byCurrency.find((c) => c.currency === 'EUR')).toBeDefined();
  });

  it('A1b decision 1B: the refund counts in the month of the credit, which may go negative', async () => {
    const w = await world('REF-A1B');
    const coat = await w.spend('100', '2026-10-05');
    const octoberBefore = await monthly(w.h, OCT);
    await w.spend('30', '2026-11-03');
    await w.link(await w.receive('100', '2026-11-10'), [coat, '100']);
    const october = await monthly(w.h, OCT);
    expect(october.byCurrency).toEqual(octoberBefore.byCurrency);
    expect(await eur(w.h)).toEqual({ income: '0.000000', gross: '30.000000', refunds: '100.000000', net: '-70.000000' });
    const year = await reports.annual(w.h, 2026, { role: 'OWNER', personId: null });
    expect(year.months[9]).toMatchObject({ grossExpenses: '100.000000', refunds: '0.000000', expenses: '100.000000' });
    expect(year.months[10]).toMatchObject({ grossExpenses: '30.000000', refunds: '100.000000', expenses: '-70.000000' });
    expect([year.grossExpenses, year.refunds, year.expenses]).toEqual(['130.000000', '100.000000', '30.000000']);
    const csv = await reports.exportAnnualCsv(w.h, 2026, { role: 'OWNER', personId: null });
    expect(csv).toContain('month,2026-11,EUR,0.000000,-70.000000,70.000000,-30.000000,30.000000,100.000000');
    // The detail of the purchase is always right, whatever the month.
    expect(await refunds.detail(w.h, coat, { role: 'OWNER', personId: null })).toMatchObject({ gross: '100.000000', net: '0.000000' });
  });

  it('A2 no double counting: the household net is the same before and after, and per person adds up', async () => {
    const w = await world('REF-A2');
    const person = async (name: string) => {
      const id = newId();
      await prisma.person.create({ data: { id, householdId: w.h, displayName: name } });
      return id;
    };
    const [ana, rui] = [await person('Pessoa A'), await person('Pessoa B')];
    const [accAna, accRui] = [await w.account({ holderPersonId: ana }), await w.account({ holderPersonId: rui })];
    const purchase = await w.spend('90', '2026-11-02', { accountId: accAna });
    const back = await w.receive('90', '2026-11-09', { accountId: accRui });
    const before = await monthly(w.h);
    await w.link(back, [purchase, '40']);
    const after = await monthly(w.h);
    expect(after.net).toBe(before.net);
    expect([after.income, after.refunds, after.expenses]).toEqual(['50.000000', '40.000000', '50.000000']);
    // The abatement follows who paid; the income leaves whoever received the money.
    const [a, r] = [await monthly(w.h, NOV, ana), await monthly(w.h, NOV, rui)];
    expect([a.income, a.expenses]).toEqual(['0.000000', '50.000000']);
    expect([r.income, r.expenses]).toEqual(['50.000000', '0.000000']);
    expect(sumAmounts([a.net, r.net]).toFixed(6)).toBe(after.net);
  });

  it('A3 budget shows gross, refunded and net per category and currency, and judges the limit on the net', async () => {
    const w = await world('REF-A3');
    const old = await w.spend('100', '2026-10-05');
    const now = await w.spend('90', '2026-11-05');
    await budgets.setLimit(w.h, { month: NOV, categoryId: w.expenseCategoryId, currency: 'EUR', plannedAmount: '100' });
    const line = async () => (await budgets.status(w.h, NOV, { role: 'OWNER', personId: null })).byCurrency[0]!;
    expect((await line()).lines[0]).toMatchObject({ grossSpent: '90.000000', refunded: '0.000000', spent: '90.000000', status: 'NEAR' });
    await w.link(await w.receive('40'), [now, '40']);
    expect((await line()).lines[0]).toMatchObject({ grossSpent: '90.000000', refunded: '40.000000', spent: '50.000000', status: 'OK' });
    expect((await line()).totals).toMatchObject({ totalGross: '90.000000', totalRefunded: '40.000000', totalSpent: '50.000000' });
    // A refund of last month's purchase gives room back this month.
    await w.link(await w.receive('100'), [old, '100']);
    expect((await line()).lines[0]).toMatchObject({ refunded: '140.000000', spent: '-50.000000', available: '150.000000', status: 'OK' });
    const october = (await budgets.status(w.h, OCT, { role: 'OWNER', personId: null })).byCurrency[0]!;
    expect(october.totals).toMatchObject({ totalSpent: '100.000000', totalRefunded: '0.000000' });
  });

  it('A3b a month with only a refund still lists its currency, without any limit', async () => {
    const w = await world('REF-A3B');
    const old = await w.spend('15', '2026-10-05');
    await w.link(await w.receive('15'), [old, '15']);
    expect((await budgets.status(w.h, NOV, { role: 'OWNER', personId: null })).byCurrency[0]!.totals).toMatchObject({
      unbudgetedSpend: '-15.000000',
      totalGross: '0.000000',
      totalRefunded: '15.000000',
    });
    expect((await dashboard.summary(w.h, { role: 'OWNER', personId: null }, NOV)).topCategories).toEqual([]);
  });

  it('A4 card: the statement total is what the postings say, linked or not; the category is reduced', async () => {
    const w = await world('REF-A4');
    const card = await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 });
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).accountId;
    const purchase = await transactions.createExpense(w.h, {
      cardId: card.id,
      categoryId: w.expenseCategoryId,
      amount: '200',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'No cartão',
    });
    // A credit assigned to the statement reduces its total through its postings.
    const credit = await ledger.createTransaction({
      householdId: w.h,
      kind: 'INCOME',
      description: 'Estorno no cartão',
      date: day('2026-11-08'),
      cardStatementId: purchase.cardStatementId,
      postings: [
        { accountId: cardAccount, amount: '50', currency: 'EUR' },
        { categoryId: w.incomeCategoryId, amount: '-50', currency: 'EUR' },
      ],
    });
    await cards.recalculateStatement(purchase.cardStatementId!);
    const total = async () =>
      (await prisma.cardStatement.findUniqueOrThrow({ where: { id: purchase.cardStatementId! } })).totalAmount.toFixed(2);
    expect(await total()).toBe('150.00');
    await w.link(credit, [purchase.id, '50']);
    await cards.recalculateStatement(purchase.cardStatementId!);
    expect(await total()).toBe('150.00');
    expect(await eur(w.h)).toEqual({ income: '0.000000', gross: '200.000000', refunds: '50.000000', net: '150.000000' });
  });

  it('A5 a refund converts at the rate of the credit date and keeps both totals consistent', async () => {
    const w = await world('REF-A5', 'BRL');
    const purchase = await w.spend('1000', '2026-10-05');
    const back = await w.receive('400', '2026-11-10');
    await rates.create(w.h, { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.20', referenceDate: day('2026-10-01'), source: 'teste' });
    await rates.create(w.h, { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.16', referenceDate: day('2026-11-01'), source: 'teste' });
    await w.link(back, [purchase, '250']);
    const report = await monthly(w.h);
    expect([report.income, report.refunds, report.expenses]).toEqual(['24.000000', '40.000000', '-40.000000']);
  });
});

describe('refund links: installments and distributions (decision 3A)', () => {
  const installments = async (w: Awaited<ReturnType<typeof world>>) => {
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    await transactions.createInstallmentPurchase(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      totalAmount: '300',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-05'),
      description: 'Telemóvel',
    });
    const rows = await prisma.transaction.findMany({ where: { householdId: w.h, installmentId: { not: null } }, orderBy: { date: 'asc' } });
    return rows.map((r) => r.id);
  };

  it('one credit of 300 is split over three installments, atomically', async () => {
    const w = await world('REF-INST');
    const parts = await installments(w);
    const back = await w.receive('300', '2026-11-20');
    // Later installments are dated after the credit: what counts is the purchase date.
    const found = await refunds.candidates(w.h, back, { role: 'OWNER', personId: null });
    expect(found.items.map((i) => i.installment?.sequence)).toEqual([1, 2, 3]);
    await expect(w.link(back, [parts[0]!, '100'], [parts[1]!, '100'], [parts[2]!, '100.01'])).rejects.toBeInstanceOf(BadRequestException);
    expect(await activeLinks(w.h)).toHaveLength(0);
    await w.link(back, ...parts.map((id): [string, string] => [id, '100']));
    expect((await eur(w.h)).refunds).toBe('300.000000');
    expect((await refunds.detail(w.h, back, { role: 'OWNER', personId: null })).links).toHaveLength(3);
    for (const id of parts) expect(await refunds.detail(w.h, id, { role: 'OWNER', personId: null })).toMatchObject({ net: '0.000000' });
  });

  it('one expense takes several partial refunds, and one refund several expenses', async () => {
    const w = await world('REF-MN');
    const [x, y] = [await w.spend('100'), await w.spend('100')];
    const [c1, c2] = [await w.receive('120'), await w.receive('80')];
    await w.link(c1, [x, '70'], [y, '50']);
    await w.link(c2, [x, '30'], [y, '50']);
    expect(await activeSum(w.h)).toBe('200.00');
    for (const id of [x, y])
      expect(await refunds.detail(w.h, id, { role: 'OWNER', personId: null })).toMatchObject({ refunded: '100.000000', net: '0.000000' });
    expect((await eur(w.h)).income).toBe('0.000000');
  });
});

describe('refund links: other paths cannot break a link', () => {
  it('a linked credit or expense is neither suggested nor accepted as a transfer', async () => {
    const w = await world('REF-PAIR');
    const other = await w.account();
    const purchase = await w.spend('77');
    const back = await w.receive('77', '2026-11-03', { accountId: other });
    const involved = async () =>
      (await pairing.candidates(w.h, { role: 'OWNER', personId: null }, day('2026-11-01'), day('2026-11-30'))).candidates.length;
    expect(await involved()).toBeGreaterThan(0);
    const target = await w.spend('77', '2026-10-01');
    await w.link(back, [target, '77']);
    expect(await involved()).toBe(0);
    await expect(await refusalOf(pairing.pair(w.h, purchase, back))).toMatch(/reembolso/);
    expect(await activeLinks(w.h)).toHaveLength(1);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: back } })).status).toBe('CLEARED');
  });

  it('benefit card reversals and linked refunds together never exceed the purchase', async () => {
    const w = await world('REF-BEN');
    const card = (
      await benefits.create(w.h, { name: 'Refeição', currency: 'EUR', openingBalance: '500', openingBalanceDate: day('2026-01-01') })
    ).id;
    const purchase = (
      await benefits.purchase(w.h, card, {
        amount: '100',
        categoryId: w.expenseCategoryId,
        date: day('2026-11-05'),
        description: 'Mercado',
      })
    ).id;
    const reversal = (await benefits.reverse(w.h, card, purchase, { amount: '30', date: day('2026-11-06') })).id;
    await expect(await refusalOf(w.link(await w.receive('80'), [purchase, '70.01']))).toMatch(/elegível/);
    await expect(await refusalOf(w.link(await w.receive('10'), [reversal, '10']))).toMatch(/estorno/);
    await w.link(await w.receive('50'), [purchase, '50']);
    await expect(await refusalOf(benefits.reverse(w.h, card, purchase, { amount: '20.01', date: day('2026-11-07') }))).toMatch(
      /reembolsos ligados/,
    );
    await benefits.reverse(w.h, card, purchase, { amount: '20', date: day('2026-11-07') });
    expect(await refunds.detail(w.h, purchase, { role: 'OWNER', personId: null })).toMatchObject({
      gross: '100.000000',
      reversed: '50.000000',
      refunded: '50.000000',
      net: '0.000000',
    });
    expect(await eur(w.h)).toMatchObject({ gross: '100.000000', refunds: '100.000000', net: '0.000000' });
  });

  it('the description search of the candidates treats % and _ as text', async () => {
    const w = await world('REF-LIKE');
    await w.spend('10', '2026-11-02', { description: 'Desconto 100% algodão' });
    await w.spend('11', '2026-11-02', { description: 'Desconto 1000 algodão' });
    const back = await w.receive('10');
    const found = await refunds.candidates(w.h, back, { role: 'OWNER', personId: null }, '100%');
    expect(found.items.map((i) => i.description)).toEqual(['Desconto 100% algodão']);
  });
});

describe('refund links: concurrency', () => {
  const ROUNDS = 6;

  it('the identical association sent many times at once creates exactly one link', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C1');
      const purchase = await w.spend('300');
      const back = await w.receive('300');
      // A part that would fit three times: only the pair rule can stop the repeats.
      const results = await Promise.allSettled(Array.from({ length: 5 }, () => w.link(back, [purchase, '100'])));
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      expect(await activeSum(w.h)).toBe('100.00');
    }
  });

  it('the same refund sent to different expenses at once is never spent twice', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C2');
      const targets = [await w.spend('100'), await w.spend('100'), await w.spend('100')];
      const back = await w.receive('100');
      const results = await Promise.allSettled(targets.map((t) => w.link(back, [t, '100'])));
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      expect(await activeSum(w.h)).toBe('100.00');
    }
  });

  it('crossed distributions neither deadlock nor lose a link', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C3');
      const [x, y] = [await w.spend('100'), await w.spend('100')];
      const [a, b] = [await w.receive('100'), await w.receive('100')];
      const results = await Promise.allSettled([w.link(a, [x, '50'], [y, '50']), w.link(b, [y, '50'], [x, '50'])]);
      expect(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))).toEqual(['ok', 'ok']);
      expect(await activeSum(w.h)).toBe('200.00');
    }
  });

  it('linking against cancelling the expense: never a cancelled expense with a live link', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C4');
      const purchase = await w.spend('60');
      const back = await w.receive('60');
      const results = await Promise.allSettled([w.link(back, [purchase, '60']), transactions.cancel(w.h, purchase, 'corrida')]);
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      const status = (await prisma.transaction.findUniqueOrThrow({ where: { id: purchase } })).status;
      expect(await activeSum(w.h)).toBe(status === 'CANCELLED' ? '0.00' : '60.00');
    }
  });

  it('linking against cancelling the credit: a cancelled credit never keeps a live link', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C5');
      const purchase = await w.spend('60');
      const back = await w.receive('60');
      const results = await Promise.allSettled([w.link(back, [purchase, '60']), transactions.cancel(w.h, back, 'corrida')]);
      expectCleanRefusals(results);
      expect(results[1]!.status).toBe('fulfilled');
      expect(await activeLinks(w.h)).toHaveLength(0);
    }
  });

  it('linking against pairing as a transfer: only one of the two happens', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C6');
      const other = await w.account();
      const out = await w.spend('45', '2026-11-03');
      const back = await w.receive('45', '2026-11-03', { accountId: other });
      const target = await w.spend('45', '2026-10-01');
      const results = await Promise.allSettled([w.link(back, [target, '45']), pairing.pair(w.h, out, back)]);
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      const status = (await prisma.transaction.findUniqueOrThrow({ where: { id: back } })).status;
      expect(await activeSum(w.h)).toBe(status === 'CANCELLED' ? '0.00' : '45.00');
    }
  });

  it('linking against a benefit reversal: together they never exceed the purchase', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C7');
      const card = (
        await benefits.create(w.h, { name: 'Refeição', currency: 'EUR', openingBalance: '500', openingBalanceDate: day('2026-01-01') })
      ).id;
      const purchase = (
        await benefits.purchase(w.h, card, {
          amount: '100',
          categoryId: w.expenseCategoryId,
          date: day('2026-11-05'),
          description: 'Mercado',
        })
      ).id;
      const back = await w.receive('70');
      const results = await Promise.allSettled([
        w.link(back, [purchase, '70']),
        benefits.reverse(w.h, card, purchase, { amount: '70', date: day('2026-11-06') }),
      ]);
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      expect(await refunds.detail(w.h, purchase, { role: 'OWNER', personId: null })).toMatchObject({ net: '30.000000' });
    }
  });

  it('two simultaneous unlinks: one wins and there is one audit event', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const w = await world('REF-C8');
      const purchase = await w.spend('60');
      const { linkIds } = await w.link(await w.receive('60'), [purchase, '60']);
      const results = await Promise.allSettled([refunds.unlink(w.h, linkIds[0]!, 'a'), refunds.unlink(w.h, linkIds[0]!, 'b')]);
      expect(ok(results)).toBe(1);
      expectCleanRefusals(results);
      expect(await prisma.auditEvent.count({ where: { householdId: w.h, action: 'refund.unlinked' } })).toBe(1);
    }
  });

  it('the database itself refuses a second active link for the same pair', async () => {
    const w = await world('REF-DB');
    const purchase = await w.spend('100');
    const back = await w.receive('100');
    await w.link(back, [purchase, '10']);
    const row = { householdId: w.h, creditTransactionId: back, expenseTransactionId: purchase, currency: 'EUR' };
    await expect(await refusalOf(prisma.refundLink.create({ data: { id: newId(), ...row, amount: '10' } }))).toMatch(/Unique constraint/);
    await expect(prisma.refundLink.create({ data: { id: newId(), ...row, expenseTransactionId: back, amount: '10' } })).rejects.toThrow();
    await expect(
      prisma.refundLink.create({ data: { id: newId(), ...row, amount: '0', unlinkedAt: new Date(), unlinkReason: 'x' } }),
    ).rejects.toThrow();
    await expect(prisma.refundLink.updateMany({ where: { householdId: w.h }, data: { unlinkedAt: new Date() } })).rejects.toThrow();
  });
});

describe('refund links: isolation and audit', () => {
  it('I1 household B cannot link, unlink or read links of A, nor mix its movements with theirs', async () => {
    const a = await world('REF-I1A');
    const b = await world('REF-I1B');
    const [aPurchase, aBack] = [await a.spend('50'), await a.receive('50')];
    const [bPurchase, bBack] = [await b.spend('50'), await b.receive('50')];
    const { linkIds } = await a.link(aBack, [aPurchase, '20']);
    const missing = (p: Promise<unknown>) => expect(p).rejects.toBeInstanceOf(NotFoundException);
    await missing(b.link(aBack, [bPurchase, '10']));
    await missing(b.link(bBack, [aPurchase, '10']));
    await missing(b.link(bBack, [bPurchase, '10'], [aPurchase, '10']));
    await missing(refunds.unlink(b.h, linkIds[0]!, 'não é meu'));
    await missing(refunds.detail(b.h, aPurchase, { role: 'OWNER', personId: null }));
    await missing(refunds.candidates(b.h, aBack, { role: 'OWNER', personId: null }));
    expect((await refunds.candidates(b.h, bBack, { role: 'OWNER', personId: null })).items.map((i) => i.transactionId)).toEqual([
      bPurchase,
    ]);
    expect(await eur(b.h)).toEqual({ income: '50.000000', gross: '50.000000', refunds: '0.000000', net: '50.000000' });
    expect(await activeLinks(b.h)).toHaveLength(0);
    expect(await activeSum(a.h)).toBe('20.00');
  });

  it('I2 every link and unlink writes one audit event in the same transaction; a failure leaves nothing', async () => {
    const w = await world('REF-I2');
    const actor = newId();
    const [x, y] = [await w.spend('10'), await w.spend('10')];
    const back = await w.receive('20');
    const events = () => prisma.auditEvent.findMany({ where: { householdId: w.h, entityType: 'RefundLink' }, orderBy: { id: 'asc' } });
    // The second audit write fails: neither link nor the first event survives.
    const original = prisma.$transaction.bind(prisma);
    let writes = 0;
    const failing = new RefundsService({
      ...prisma,
      $transaction: (fn: (tx: never) => Promise<unknown>) =>
        original((tx) => {
          const create = tx.auditEvent.create.bind(tx.auditEvent);
          const wrapped = new Proxy(tx, {
            get: (target, key) =>
              key === 'auditEvent'
                ? {
                    create: (args: Parameters<typeof create>[0]) =>
                      ++writes === 2 ? Promise.reject(new Error('falha forçada')) : create(args),
                  }
                : Reflect.get(target, key),
          });
          return fn(wrapped as never);
        }),
    } as never);
    await expect(
      await refusalOf(
        failing.link(
          w.h,
          {
            creditTransactionId: back,
            allocations: [
              { expenseTransactionId: x, amount: '10' },
              { expenseTransactionId: y, amount: '10' },
            ],
          },
          actor,
        ),
      ),
    ).toContain('falha forçada');
    expect(await prisma.refundLink.count({ where: { householdId: w.h } })).toBe(0);
    expect(await events()).toHaveLength(0);

    const { linkIds } = await refunds.link(
      w.h,
      { creditTransactionId: back, allocations: [{ expenseTransactionId: x, amount: '10' }] },
      actor,
    );
    await refunds.unlink(w.h, linkIds[0]!, 'engano', actor);
    const log = await events();
    expect(log.map((e) => [e.action, e.actorId, e.entityId])).toEqual([
      ['refund.linked', actor, linkIds[0]],
      ['refund.unlinked', actor, linkIds[0]],
    ]);
    expect(log[1]!.reason).toContain('engano');
  });

  it('deleting a whole household still works with links in place', async () => {
    const w = await world('REF-CASCADE');
    await w.link(await w.receive('5'), [await w.spend('5'), '5']);
    await prisma.$transaction([
      prisma.refundLink.deleteMany({ where: { householdId: w.h } }),
      prisma.transaction.deleteMany({ where: { householdId: w.h } }),
    ]);
    expect(await prisma.refundLink.count({ where: { householdId: w.h } })).toBe(0);
  });
});

describe('money never refunds a later purchase (decision C10)', () => {
  it('refuses a purchase dated after the money arrived, writing nothing; the same day is accepted', async () => {
    const w = await world('C10-DATES');
    const credit = await w.receive('30', '2026-11-10');
    const later = await w.spend('30', '2026-11-11', { description: 'Compra posterior' });
    await expect(await refusalOf(w.link(credit, [later, '10']))).toMatch(/anterior à compra «Compra posterior» \(2026-11-11\)/);
    const sameDay = await w.spend('30', '2026-11-10');
    // All or nothing: one invalid expense refuses the whole distribution.
    await expect(await refusalOf(w.link(credit, [sameDay, '10'], [later, '10']))).toMatch(/anterior à compra/);
    expect(await activeLinks(w.h)).toEqual([]);
    expect(await prisma.auditEvent.count({ where: { householdId: w.h, action: 'refund.linked' } })).toBe(0);
    await w.link(credit, [sameDay, '10']);
    expect(await activeSum(w.h)).toBe('10.00');
  });

  it('judges installments by the purchase date, not by their due dates', async () => {
    const w = await world('C10-INSTALLMENTS');
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    await transactions.createInstallmentPurchase(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      totalAmount: '90',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-05'),
      description: 'Parcelado',
    });
    const parts = await prisma.transaction.findMany({
      where: { householdId: w.h, installmentId: { not: null } },
      orderBy: { date: 'asc' },
    });
    const before = await w.receive('30', '2026-11-04');
    await expect(await refusalOf(w.link(before, [parts[0]!.id, '10']))).toMatch(/2026-11-05/);
    const after = await w.receive('30', '2026-11-06');
    // The third installment is due months later and can still be refunded.
    await w.link(after, [parts[2]!.id, '10']);
    expect(await activeSum(w.h)).toBe('10.00');
    const listed = await transactions.list(w.h, { role: 'OWNER', personId: null }, { kind: 'EXPENSE' });
    expect(listed.items.find((t) => t.id === parts[2]!.id)!.installment!.purchaseDate).toBe('2026-11-05');
  });

  it('also stops a refund recorded from the card, leaving no income behind', async () => {
    const w = await world('C10-CARD');
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const purchase = await transactions.createExpense(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      amount: '40',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Compra',
    });
    await expect(
      await refusalOf(
        transactions.recordCardRefund(w.h, {
          cardId: card,
          categoryId: w.incomeCategoryId,
          amount: '10',
          date: day('2026-11-11'),
          description: 'Cedo demais',
          purchaseTransactionId: purchase.id,
          idempotencyKey: newId(),
        }),
      ),
    ).toMatch(/anterior à compra/);
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'INCOME' } })).toBe(0);
  });

  it('keeps an older invalid link and points it out, for a person to undo', async () => {
    const w = await world('C10-LEGACY');
    const credit = await w.receive('30', '2026-11-10');
    const expense = await w.spend('30', '2026-11-02');
    await w.link(credit, [expense, '10']);
    // As such a link was left before C10 existed.
    await prisma.transaction.update({ where: { id: expense }, data: { date: day('2026-11-20') } });
    expect((await refunds.detail(w.h, credit, { role: 'OWNER', personId: null })).links.map((l) => [l.active, l.beforePurchase])).toEqual([
      [true, true],
    ]);
    expect(await activeSum(w.h)).toBe('10.00');
  });
});

describe('the purchases offered to a refund are those bought by its date (DE-12, server-side)', () => {
  it('filters the card purchases by purchase date, so a later purchase never comes back', async () => {
    const w = await world('C10-OFFER');
    const card = (await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
    const before = await transactions.createExpense(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-05'),
      description: 'Antes',
    });
    const after = await transactions.createExpense(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Depois',
    });
    // Installments are offered by their purchase date, not by the due dates of their parts.
    await transactions.createInstallmentPurchase(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      totalAmount: '90',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-05'),
      description: 'Parcelado',
    });
    await transactions.createInstallmentPurchase(w.h, {
      cardId: card,
      categoryId: w.expenseCategoryId,
      totalAmount: '90',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-20'),
      description: 'Parcelado depois',
    });

    const all = await transactions.list(w.h, { role: 'OWNER', personId: null }, { accountId: cardAccount, kind: 'EXPENSE', limit: 50 });
    expect(all.items).toHaveLength(8);

    const offered = await transactions.list(
      w.h,
      { role: 'OWNER', personId: null },
      { accountId: cardAccount, kind: 'EXPENSE', purchasedTo: day('2026-11-10'), limit: 50 },
    );
    const ids = offered.items.map((t) => t.id);
    expect(ids).toContain(before.id);
    expect(ids).not.toContain(after.id);
    expect(offered.items.filter((t) => t.installment).map((t) => t.installment!.purchaseDate)).toEqual([
      '2026-11-05',
      '2026-11-05',
      '2026-11-05',
    ]);
    expect(offered.items).toHaveLength(4);
  });
});
