/** Decisions D13 (dated contract prices), D14 (one source of commitments) and D17 (credits and discarded charges). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { householdToday } from '../../src/shared/household-today';
import { newId } from '../../src/shared/id';
import { replayMigrationSql } from './migration-replay';

const { prisma, accounts, transactions } = connect();
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const recurring = new RecurringService(prisma);
const calendar = new CalendarService(prisma);
const dashboard = new DashboardService(prisma, accounts, calendar, new ReportsService(prisma, new ExchangeRatesService(prisma)));
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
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
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const bill = async (total: string, periodEnd: string, contractId?: string, dueDate = '2026-11-20') => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: h,
        providerId,
        contractId,
        periodStart: day(periodEnd.slice(0, 8) + '01'),
        periodEnd: day(periodEnd),
        issueDate: day(periodEnd),
        dueDate: day(dueDate),
        totalAmount: total,
        currency: 'EUR',
      },
    });
    return id;
  };
  const today = await householdToday(prisma, h);
  return { ...H, h, bank, providerId, bill, today };
}

describe('contract prices are dated (D13)', () => {
  async function priced(label: string) {
    const w = await world(label);
    const { id } = await contracts.create(w.h, {
      providerId: w.providerId,
      name: 'Internet',
      startDate: '2026-01-01',
      currency: 'EUR',
      contractedAmount: '40',
    });
    const september = await w.bill('40', '2026-09-30', id);
    const billed = async (billId: string) => {
      const r = await audit.auditBill(w.h, billId, false);
      return [r.contracted, r.findings.map((f) => f.type).filter((t) => t !== 'PAYMENT_MISMATCH')];
    };
    const versions = async () =>
      (await contracts.list(w.h))[0]!.priceHistory.map((v) => [v.effectiveFrom, v.contractedAmount, v.superseded]);
    return { ...w, contractId: id, september, billed, versions };
  }

  it('a new price applies from today: past bills keep their comparison, and no alert is rewritten', async () => {
    const w = await priced('D13-NEW');
    await audit.auditBill(w.h, w.september, true);
    const alerts = () =>
      prisma.reviewItem.findMany({ where: { householdId: w.h }, select: { status: true, title: true }, orderBy: { title: 'asc' } });
    const before = await alerts();
    await contracts.update(w.h, w.contractId, { contractedAmount: '45' });
    await audit.auditBill(w.h, w.september, true);
    expect(await w.billed(w.september)).toEqual(['40.000000', []]);
    expect(await alerts()).toEqual(before);
    expect(await w.versions()).toEqual([
      ['2026-01-01', '40.000000', false],
      [iso(w.today), '45.000000', false],
    ]);
    const next = await w.bill('45', iso(plus(w.today, 1)), w.contractId);
    expect(await w.billed(next)).toEqual(['45.000000', []]);
    expect((await contracts.list(w.h))[0]!.expectedToday).toBe('45.000000');
  });

  it('a past date must be confirmed, never goes before the latest version, and a correction keeps what it replaced', async () => {
    const w = await priced('D13-PAST');
    await expect(
      await refusalOf(contracts.update(w.h, w.contractId, { contractedAmount: '42', priceEffectiveFrom: '2026-09-01' })),
    ).toMatch(/Confirme/);
    expect(await w.versions()).toHaveLength(1);
    await contracts.update(w.h, w.contractId, { contractedAmount: '42', priceEffectiveFrom: '2026-09-01', confirmPastPrice: true });
    expect(await w.billed(w.september)).toEqual(['42.000000', ['CONTRACT_MISMATCH']]);
    await expect(
      await refusalOf(
        contracts.update(w.h, w.contractId, { contractedAmount: '43', priceEffectiveFrom: '2026-08-01', confirmPastPrice: true }),
      ),
    ).toMatch(/não pode começar antes/);
    await expect(
      contracts.update(w.h, w.contractId, { contractedAmount: '43', priceEffectiveFrom: '2025-12-01', confirmPastPrice: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await contracts.update(w.h, w.contractId, { contractedAmount: '40', priceEffectiveFrom: '2026-09-01', confirmPastPrice: true });
    expect(await w.versions()).toEqual([
      ['2026-01-01', '40.000000', false],
      ['2026-09-01', '42.000000', true],
      ['2026-09-01', '40.000000', false],
    ]);
    expect(await w.billed(w.september)).toEqual(['40.000000', []]);
  });

  it('discounts and tolerance are versioned too, and editing the name creates nothing', async () => {
    const w = await priced('D13-DISCOUNT');
    await contracts.update(w.h, w.contractId, { name: 'Internet nova', contractedAmount: '40' });
    expect(await w.versions()).toHaveLength(1);
    await contracts.update(w.h, w.contractId, { discountAmount: '5', promoEndsOn: '2027-12-31' });
    await contracts.update(w.h, w.contractId, { toleranceAmount: '10' });
    expect(await w.billed(w.september)).toEqual(['40.000000', []]);
    // Same day: the second change corrects the first of today and keeps it.
    expect((await w.versions()).map((v) => v[2])).toEqual([false, true, false]);
  });

  it('simultaneous changes leave one version in force per date, and another household changes nothing', async () => {
    const w = await priced('D13-RACE');
    await Promise.allSettled(['41', '42', '43'].map((amount) => contracts.update(w.h, w.contractId, { contractedAmount: amount })));
    expect((await w.versions()).filter((v) => !v[2])).toHaveLength(2);
    const other = await world('D13-ISO');
    await expect(contracts.update(other.h, w.contractId, { contractedAmount: '1' })).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('a negative bill is a credit, never income (D17)', () => {
  it('is information in the calendar and the audit, counts nowhere and takes no payment', async () => {
    const w = await world('D17-CREDIT');
    const credit = await w.bill('-15', '2026-10-31', undefined, '2026-11-20');
    const events = await calendar.events(w.h, { from: day('2026-11-01'), to: day('2026-11-30') }, day('2026-11-10'), {
      role: 'OWNER',
      personId: null,
    });
    expect(events.events.find((e) => e.id === `bill:${credit}`)).toMatchObject({
      status: 'INFO',
      direction: 'NONE',
      amount: '-15.000000',
      outstanding: null,
      countsInTotal: false,
    });
    expect(events.totalsByCurrency).toEqual([]);
    const home = await dashboard.summary(w.h, { role: 'OWNER', personId: null }, day('2026-11-10'));
    expect([home.upcoming.items, home.upcoming.totalByCurrency, home.month.income]).toEqual([[], {}, '0.000000']);
    expect((await reports.monthly(w.h, day('2026-11-15'), { role: 'OWNER', personId: null })).income).toBe('0.000000');
    expect(await audit.auditBill(w.h, credit, true)).toMatchObject({ status: 'NOT_COMPARABLE', findings: [] });
    const spend = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount: '15',
      currency: 'EUR',
      date: day('2026-11-05'),
      description: 'x',
    });
    await expect(await refusalOf(audit.linkPayment(w.h, credit, spend.id))).toMatch(/crédito do fornecedor/);
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'INCOME' } })).toBe(0);
  });
});

describe('a charge that will not arrive can be discarded (D17)', () => {
  async function ruled(label: string) {
    const w = await world(label);
    const rule = await recurring.create(w.h, {
      name: 'Ginásio',
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      expectedAmount: '30',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      startDate: day('2026-01-01'),
    });
    const first = (await prisma.expectedCharge.findFirst({ where: { ruleId: rule.id }, orderBy: { dueDate: 'asc' } }))!;
    return { ...w, rule, first };
  }

  it('needs a reason, closes the missing alert, keeps the history and is never expected again', async () => {
    const w = await ruled('D17-DISMISS');
    const later = plus(w.first.dueDate, 20);
    await recurring.detectMissingCharges(w.h, later);
    await expect(await refusalOf(recurring.dismissCharge(w.h, w.first.id, '  '))).toMatch(/motivo/);
    const actor = newId();
    await recurring.dismissCharge(w.h, w.first.id, 'contrato cancelado', actor);
    expect(await prisma.expectedCharge.findUniqueOrThrow({ where: { id: w.first.id } })).toMatchObject({
      status: 'DISMISSED',
      dismissReason: 'contrato cancelado',
      dismissedById: actor,
    });
    const alert = await prisma.reviewItem.findFirstOrThrow({ where: { householdId: w.h, subjectId: w.first.id } });
    expect([alert.status, alert.resolution]).toEqual(['RESOLVED', 'Cobrança descartada: contrato cancelado']);
    expect(await prisma.auditEvent.count({ where: { householdId: w.h, action: 'recurring.charge_dismissed', actorId: actor } })).toBe(1);

    await recurring.generateCharges(w.h, w.rule.id);
    await recurring.detectMissingCharges(w.h, later);
    expect(await prisma.expectedCharge.count({ where: { ruleId: w.rule.id, dueDate: w.first.dueDate } })).toBe(1);
    const events = (await calendar.events(w.h, { from: w.first.dueDate, to: w.first.dueDate }, later, { role: 'OWNER', personId: null }))
      .events;
    expect(events.find((e) => e.source === 'RECURRING')).toMatchObject({ status: 'CANCELLED', detail: 'Descartada: contrato cancelado' });
    expect(
      (await dashboard.summary(w.h, { role: 'OWNER', personId: null }, w.first.dueDate)).upcoming.items.filter(
        (i) => i.dueDate === iso(w.first.dueDate),
      ),
    ).toEqual([]);
    expect((await recurring.listDismissed(w.h, w.rule.id, { role: 'OWNER', personId: null })).items).toEqual([
      { id: w.first.id, dueDate: iso(w.first.dueDate), reason: 'contrato cancelado' },
    ]);
    const spend = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount: '30',
      currency: 'EUR',
      date: w.first.dueDate,
      description: 'x',
    });
    await expect(recurring.matchCharge(w.h, w.first.id, spend.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('against a simultaneous payment only one wins; another household finds nothing', async () => {
    const w = await ruled('D17-RACE');
    const spend = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount: '30',
      currency: 'EUR',
      date: w.first.dueDate,
      description: 'x',
    });
    const results = await Promise.allSettled([
      recurring.dismissCharge(w.h, w.first.id, 'não vem'),
      recurring.matchCharge(w.h, w.first.id, spend.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const other = await world('D17-ISO');
    await expect(recurring.dismissCharge(other.h, w.first.id, 'xyz')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('the dashboard lists what the calendar lists (D14)', () => {
  it('includes service bills and manual events, and not a charge replaced by a settled bill', async () => {
    const w = await world('D14');
    const { id: contractId } = await contracts.create(w.h, {
      providerId: w.providerId,
      name: 'Luz',
      startDate: '2026-01-01',
      currency: 'EUR',
      contractedAmount: '40',
    });
    const rule = await recurring.create(w.h, {
      name: 'Luz',
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      contractId,
      expectedAmount: '40',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 10,
      startDate: day('2026-01-01'),
    });
    const charge = (await prisma.expectedCharge.findFirst({ where: { ruleId: rule.id }, orderBy: { dueDate: 'asc' } }))!;
    const settled = await w.bill('40', iso(plus(charge.dueDate, -5)), contractId, iso(charge.dueDate));
    const debit = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount: '40',
      currency: 'EUR',
      date: plus(charge.dueDate, -1),
      description: 'luz',
    });
    await audit.linkPayment(w.h, settled, debit.id);
    await w.bill('25', iso(plus(charge.dueDate, -3)), undefined, iso(plus(charge.dueDate, 2)));
    await calendar.createManual(w.h, {
      title: 'Imposto fictício',
      startDate: plus(charge.dueDate, 3),
      amount: '12',
      currency: 'EUR',
    } as never);
    const from = plus(charge.dueDate, -6);
    const home = await dashboard.summary(w.h, { role: 'OWNER', personId: null }, from);
    const events = await calendar.events(w.h, { from, to: plus(from, 30) }, from, { role: 'OWNER', personId: null });
    const due = events.events.filter((e) => e.direction === 'OUT' && !['PAID', 'CANCELLED', 'INFO'].includes(e.status));
    expect(home.upcoming.items.map((i) => [i.kind, i.dueDate, i.amount])).toEqual(due.map((e) => [e.source, e.date, e.outstanding]));
    expect(home.upcoming.items.map((i) => i.kind)).toEqual(expect.arrayContaining(['BILL', 'MANUAL']));
    expect(home.upcoming.items.some((i) => i.dueDate === iso(charge.dueDate))).toBe(false);
  });
});

describe('the price migration backfills existing contracts (D13)', () => {
  it('gives each one a version from its start with its current terms', async () => {
    const w = await world('D13-BACKFILL');
    const { id } = await contracts.create(w.h, {
      providerId: w.providerId,
      name: 'Antigo',
      startDate: '2025-03-01',
      currency: 'EUR',
      contractedAmount: '20',
      discountAmount: '2',
      promoEndsOn: '2026-12-31',
      toleranceAmount: '1',
    });
    const expected = (await contracts.list(w.h))[0]!.priceHistory;
    await prisma.contractPriceVersion.deleteMany({ where: { contractId: id } });
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261126280000_contract_price_versions/migration.sql'), 'utf8');
    await replayMigrationSql(
      prisma,
      `${sql.slice(sql.indexOf('INSERT INTO "contract_price_versions"')).replace('INSERT INTO "contract_price_versions"', 'INSERT INTO "finance"."contract_price_versions"').replace(/;\s*$/, '')} WHERE "id" = '${id}'`,
    );
    expect((await contracts.list(w.h))[0]!.priceHistory).toEqual(expected);
  });
});
