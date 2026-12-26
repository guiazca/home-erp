/** Financial calendar against real PostgreSQL: acceptance criteria of docs/plans/11. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { CalendarService, type CalendarQuery } from '../../src/modules/finance/calendar/calendar.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { PeopleService } from '../../src/platform/people/people.service';
import { newId } from '../../src/shared/id';
import { add, toMoneyString } from '../../src/shared/money';

const { prisma, ledger, accounts, cards, transactions } = connect();
const calendar = new CalendarService(prisma);
const recurring = new RecurringService(prisma);
const providers = new ProvidersService(prisma);
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const bills = new BillsService(prisma);
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const people = new PeopleService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date('2026-11-26T12:00:00Z');
const read = (h: string, from = '2026-11-01', to = '2027-01-31', extra: Partial<CalendarQuery> = {}, now = NOW) =>
  calendar.events(h, { from: day(from), to: day(to), ...extra }, now, { role: 'OWNER', personId: null });
const only = async (h: string, source: string, from?: string, to?: string) =>
  (await read(h, from, to)).events.filter((e) => e.source === source);

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const bank = (
    await accounts.create(H.householdId, { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000' })
  ).id;
  const providerId = (await providers.create(H.householdId, { name: 'Fornecedor Ficticio' })).id;
  const bill = async (total: string, dueDate: string, contractId?: string) =>
    (
      await bills.create(H.householdId, {
        providerId,
        contractId,
        currency: 'EUR',
        totalAmount: total,
        periodStart: day('2026-11-01'),
        periodEnd: day('2026-11-30'),
        issueDate: day('2026-11-20'),
        dueDate: day(dueDate),
      })
    ).id;
  const debit = async (amount: string) =>
    (
      await transactions.createExpense(H.householdId, {
        accountId: bank,
        categoryId: H.expenseCategoryId,
        amount,
        currency: 'EUR',
        date: day('2026-11-25'),
        description: 'Débito',
      })
    ).id;
  return { ...H, bank, providerId, bill, debit };
}

/** Every table a calendar read could be tempted to write. */
const snapshot = async (householdId: string) => [
  await prisma.transaction.count({ where: { householdId } }),
  await prisma.expectedCharge.count({ where: { rule: { householdId } } }),
  await prisma.calendarEvent.count({ where: { householdId } }),
  await prisma.auditEvent.count({ where: { householdId } }),
];

describe('derived events follow their source', () => {
  it('1–3. a bill appears by itself, moves without duplicating, and is paid only by linked debits', async () => {
    const S = await setup('CAL-BILL');
    const id = await S.bill('100', '2026-12-10');
    expect(await only(S.householdId, 'BILL')).toEqual([
      expect.objectContaining({ id: `bill:${id}`, date: '2026-12-10', status: 'CONFIRMED', outstanding: '100.000000' }),
    ]);

    await prisma.bill.update({ where: { id }, data: { dueDate: day('2026-12-15') } });
    expect((await only(S.householdId, 'BILL')).map((e) => [e.id, e.date])).toEqual([[`bill:${id}`, '2026-12-15']]);

    await audit.linkPayment(S.householdId, id, await S.debit('40'));
    expect((await only(S.householdId, 'BILL'))[0]).toMatchObject({ status: 'PARTIALLY_PAID', outstanding: '60.000000' });
    const rest = await S.debit('60');
    await audit.linkPayment(S.householdId, id, rest);
    expect((await only(S.householdId, 'BILL'))[0]).toMatchObject({ status: 'PAID', outstanding: '0.000000' });
    await transactions.cancel(S.householdId, rest, 'engano');
    expect((await only(S.householdId, 'BILL'))[0]!.status).toBe('PARTIALLY_PAID');
  });

  it('time alone never pays: an unpaid past bill is overdue', async () => {
    const S = await setup('CAL-OVERDUE');
    await S.bill('10', '2026-11-20');
    expect((await only(S.householdId, 'BILL'))[0]).toMatchObject({ status: 'OVERDUE', detail: 'Sem débito ligado a esta fatura.' });
  });

  it('"today" is the household date, not the UTC date', async () => {
    const S = await setup('CAL-TZ');
    await S.bill('10', '2026-11-25');
    await prisma.household.update({ where: { id: S.householdId }, data: { timezone: 'America/Sao_Paulo' } });
    const atNight = new Date('2026-11-26T01:30:00Z'); // still the 25th in São Paulo
    const result = await read(S.householdId, '2026-11-01', '2026-11-30', {}, atNight);
    expect(result).toMatchObject({ today: '2026-11-25', timezone: 'America/Sao_Paulo' });
    expect(result.events.find((e) => e.source === 'BILL')!.status).toBe('CONFIRMED');
  });

  it('4. recurring: future dates are computed without writing; pausing stops them', async () => {
    const S = await setup('CAL-REC');
    const rule = await recurring.create(S.householdId, {
      name: 'Ginásio',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2026-01-31'),
      expectedAmount: '30',
      accountId: S.bank,
    });
    const before = await snapshot(S.householdId);

    const far = await read(S.householdId, '2027-02-01', '2027-04-30');

    expect(far.events.map((e) => [e.date, e.status])).toEqual([
      ['2027-02-28', 'FORECAST'],
      ['2027-03-31', 'FORECAST'],
      ['2027-04-30', 'FORECAST'],
    ]);
    expect(new Set(far.events.map((e) => e.id)).size).toBe(3);
    expect(await snapshot(S.householdId)).toEqual(before);
    await recurring.update(S.householdId, rule.id, { isActive: false });
    expect((await read(S.householdId, '2027-02-01', '2027-04-30')).events).toEqual([]);
  });

  it('a variable amount stays unknown instead of being invented', async () => {
    const S = await setup('CAL-VAR');
    await recurring.create(S.householdId, {
      name: 'Luz',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2026-12-05'),
      isVariable: true,
    });
    const result = await read(S.householdId, '2026-12-01', '2026-12-31');
    expect(result.events[0]).toMatchObject({ amount: null, outstanding: null });
    expect(result.totalsByCurrency).toEqual([{ currency: 'EUR', toPay: '0.000000', withoutAmount: 1 }]);
  });

  it('the bill of a contract replaces the expected charge of the same contract', async () => {
    const S = await setup('CAL-SUP');
    const contractId = (
      await contracts.create(S.householdId, {
        providerId: S.providerId,
        name: 'Internet',
        currency: 'EUR',
        startDate: '2026-01-01',
        contractedAmount: '40',
      })
    ).id;
    await recurring.create(S.householdId, {
      name: 'Internet',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2026-12-08'),
      expectedAmount: '40',
      contractId,
    });
    await S.bill('41', '2026-12-10', contractId);

    const result = await read(S.householdId, '2026-12-01', '2027-01-31');

    expect(result.events.filter((e) => e.source !== 'CONTRACT').map((e) => [e.source, e.date])).toEqual([
      ['BILL', '2026-12-10'],
      ['RECURRING', '2027-01-08'],
    ]);
    expect(result.totalsByCurrency).toEqual([{ currency: 'EUR', toPay: '81.000000', withoutAmount: 0 }]);
  });

  it('5. a card statement and its installments are one outflow; currencies stay apart', async () => {
    const S = await setup('CAL-CARD');
    const card = await cards.create(S.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(S.householdId, {
      cardId: card.id,
      categoryId: S.expenseCategoryId,
      totalAmount: '300',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'Compra',
    });
    await calendar.createManual(S.householdId, { title: 'IPTU', startDate: day('2026-11-30'), amount: '500', currency: 'BRL' });

    const result = await read(S.householdId, '2026-11-01', '2026-11-30');

    expect(result.events.filter((e) => e.source === 'INSTALLMENT')).toEqual([expect.objectContaining({ countsInTotal: false })]);
    expect(result.events.some((e) => e.source === 'CARD_CLOSING' && e.status === 'INFO')).toBe(true);
    expect(result.totalsByCurrency).toEqual([
      { currency: 'BRL', toPay: '500.000000', withoutAmount: 0 },
      { currency: 'EUR', toPay: '100.000000', withoutAmount: 0 },
    ]);
  });

  it('filters by the account or card an event belongs to; manual events have none', async () => {
    const S = await setup('CAL-ACCOUNT');
    const card = await cards.create(S.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(S.householdId, {
      cardId: card.id,
      categoryId: S.expenseCategoryId,
      totalAmount: '300',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'Compra',
    });
    await calendar.createManual(S.householdId, { title: 'meu', startDate: day('2026-11-05'), amount: '5', currency: 'EUR' });

    const onCard = await read(S.householdId, '2026-11-01', '2026-11-30', { accountId: card.accountId });

    expect(onCard.events.length).toBeGreaterThan(0);
    expect(onCard.events.every((e) => e.accountId === card.accountId)).toBe(true);
    expect(onCard.events.map((e) => e.source)).toContain('INSTALLMENT');
    expect(onCard.events.some((e) => e.source === 'MANUAL')).toBe(false);
    // Another account has nothing of this card, and the bank has no event here at all.
    expect((await read(S.householdId, '2026-11-01', '2026-11-30', { accountId: S.bank })).events).toEqual([]);
  });

  it('projects commitments by month, currency and account, and agrees with the calendar totals (issue #2)', async () => {
    const S = await setup('CAL-PROJ');
    const card = await cards.create(S.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(S.householdId, {
      cardId: card.id,
      categoryId: S.expenseCategoryId,
      totalAmount: '300',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'Compra',
    });
    await S.bill('40', '2026-11-15');
    await calendar.createManual(S.householdId, { title: 'IRS', startDate: day('2026-12-30'), amount: '500', currency: 'BRL' });

    const projection = await calendar.projection(S.householdId, { from: day('2026-11-01'), to: day('2026-12-31') }, NOW, {
      role: 'OWNER',
      personId: null,
    });
    const eur = projection.rows.filter((r) => r.currency === 'EUR');
    const brl = projection.rows.filter((r) => r.currency === 'BRL');

    // Reais stay on their own line, never added to euros.
    expect(brl).toEqual([
      expect.objectContaining({ month: '2026-12', accountId: null, planned: '500.000000', committed: '500.000000', realized: '0.000000' }),
    ]);
    // The card's installments show under the card, by month.
    expect(eur.some((r) => r.accountId === card.accountId && r.month === '2026-11')).toBe(true);
    // Euros still to pay across the months are exactly what the calendar reports as still to pay: nothing counted twice.
    const calendarRead = await read(S.householdId, '2026-11-01', '2026-12-31');
    const calendarEur = calendarRead.totalsByCurrency.find((t) => t.currency === 'EUR');
    expect(toMoneyString(add(...eur.map((r) => r.committed)))).toBe(calendarEur!.toPay);
  });

  it('planned benefit top-ups appear only with a day, and become received only by a confirmed top-up', async () => {
    const S = await setup('CAL-TOPUP');
    const planned = (
      await benefits.create(S.householdId, { name: 'Com dia', currency: 'EUR', expectedTopUpAmount: '180', expectedTopUpDay: 28 })
    ).id;
    await benefits.create(S.householdId, { name: 'Sem dia', currency: 'EUR', expectedTopUpAmount: '100' });
    // The forecast starts at the card's registration month; pin it before NOW so the test does not depend on the wall clock.
    await prisma.financialAccount.update({ where: { id: planned }, data: { createdAt: day('2026-10-01') } });

    let events = await only(S.householdId, 'BENEFIT_TOPUP', '2026-11-01', '2027-01-31');
    expect(events.map((e) => [e.date, e.status, e.direction])).toEqual([
      ['2026-11-28', 'FORECAST', 'IN'],
      ['2026-12-28', 'FORECAST', 'IN'],
      ['2027-01-28', 'FORECAST', 'IN'],
    ]);

    await benefits.topUp(S.householdId, planned, { amount: '180', date: day('2026-11-27') });
    events = await only(S.householdId, 'BENEFIT_TOPUP', '2026-11-01', '2026-11-30');
    expect(events[0]!.status).toBe('PAID');
    expect(await only(S.householdId, 'BENEFIT_TOPUP', '2025-01-01', '2025-03-31')).toEqual([]);
  });
});

describe('manual events', () => {
  it('7. a yearly tax obligation is editable, markable per year, and creates no expense', async () => {
    const S = await setup('CAL-IRS');
    const person = (await people.create(S.householdId, { displayName: 'Pessoa A' })).id;
    const { id } = await calendar.createManual(S.householdId, {
      title: 'Entrega do IRS',
      kind: 'TAX',
      startDate: day('2027-06-30'),
      frequency: 'ANNUAL',
      personId: person,
    });
    const years = () => read(S.householdId, '2027-06-01', '2028-06-30').then((r) => r.events.map((e) => [e.date, e.status]));
    expect(await years()).toEqual([
      ['2027-06-30', 'FORECAST'],
      ['2028-06-30', 'FORECAST'],
    ]);

    const mark = () => calendar.setOccurrence(S.householdId, id, day('2027-06-30'), { status: 'PAID' });
    await Promise.all([mark(), mark(), mark()]);
    await calendar.setOccurrence(S.householdId, id, day('2028-06-30'), { movedTo: day('2028-06-28') });
    await calendar.updateManual(S.householdId, id, { title: 'IRS' });

    expect(await years()).toEqual([
      ['2027-06-30', 'PAID'],
      ['2028-06-28', 'FORECAST'],
    ]);
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { householdId: S.householdId, action: 'calendar.occurrence_changed' } })).toBe(2);
    await expect(calendar.updateManual(S.householdId, id, { frequency: 'MONTHLY' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(calendar.setOccurrence(S.householdId, id, day('2027-07-01'), { status: 'PAID' })).rejects.toBeInstanceOf(
      NotFoundException,
    );

    await calendar.updateManual(S.householdId, id, { isCancelled: true });
    expect(await years()).toEqual([['2027-06-30', 'PAID']]);
  });

  it('editing the date of a one-off event moves it without duplicating it, across the year end and into a short month', async () => {
    const S = await setup('CAL-EDIT');
    const { id } = await calendar.createManual(S.householdId, {
      title: 'IRS',
      kind: 'TAX',
      startDate: day('2026-12-31'),
      amount: '250.00',
      currency: 'EUR',
    });
    const mine = (from: string, to: string) => read(S.householdId, from, to).then((r) => r.events.filter((e) => e.manual?.eventId === id));

    await calendar.updateManual(S.householdId, id, { startDate: day('2027-01-01') });
    expect(await mine('2026-12-01', '2026-12-31')).toEqual([]);
    expect(await mine('2027-01-01', '2027-01-31')).toEqual([
      expect.objectContaining({ date: '2027-01-01', status: 'FORECAST', currency: 'EUR', countsInTotal: true }),
    ]);

    await calendar.updateManual(S.householdId, id, { startDate: day('2027-02-28') });
    expect((await mine('2027-01-01', '2027-02-28')).map((e) => e.date)).toEqual(['2027-02-28']);
    expect(await prisma.calendarEvent.count({ where: { householdId: S.householdId } })).toBe(1);
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(0);
  });

  it('an occurrence moved into the window from outside it is still shown, once', async () => {
    const S = await setup('CAL-MOVE');
    const { id } = await calendar.createManual(S.householdId, { title: 'Seguro', startDate: day('2027-03-01') });
    await calendar.setOccurrence(S.householdId, id, day('2027-03-01'), { movedTo: day('2027-05-10') });
    expect((await read(S.householdId, '2027-05-01', '2027-05-31')).events.map((e) => e.id)).toEqual([`manual:${id}:2027-03-01`]);
    expect((await read(S.householdId, '2027-03-01', '2027-03-31')).events).toEqual([]);
  });

  it('a cancelled occurrence owes nothing and leaves the totals; distinct occurrences may share a date (ADR-0033)', async () => {
    const S = await setup('CAL-CANC');
    const cancelled = await calendar.createManual(S.householdId, {
      title: 'Seguro',
      kind: 'INSURANCE',
      startDate: day('2026-12-28'),
      amount: '120.00',
      currency: 'EUR',
    });
    const other = await calendar.createManual(S.householdId, {
      title: 'Imposto',
      kind: 'TAX',
      startDate: day('2026-12-28'),
      amount: '60.00',
      currency: 'EUR',
    });
    await calendar.setOccurrence(S.householdId, cancelled.id, day('2026-12-28'), { status: 'CANCELLED' });

    const r = await read(S.householdId, '2026-12-01', '2026-12-31');
    expect(r.events.find((e) => e.manual?.eventId === cancelled.id)).toMatchObject({
      status: 'CANCELLED',
      countsInTotal: false,
      outstanding: '0.000000',
    });
    expect(r.events.find((e) => e.manual?.eventId === other.id)).toMatchObject({
      status: 'FORECAST',
      countsInTotal: true,
      outstanding: '60.000000',
    });
    expect(
      r.events
        .filter((e) => e.date === '2026-12-28')
        .map((e) => e.title)
        .sort(),
    ).toEqual(['Imposto', 'Seguro']);
    expect(r.totalsByCurrency).toEqual([{ currency: 'EUR', toPay: '60.000000', withoutAmount: 0 }]);
  });

  it('an unpaid past occurrence stays overdue until it is settled or cancelled', async () => {
    const S = await setup('CAL-OVERDUE');
    const { id } = await calendar.createManual(S.householdId, {
      title: 'Renda',
      kind: 'OTHER',
      startDate: day('2026-10-01'),
      amount: '500.00',
      currency: 'EUR',
    });
    const status = async (now: Date) =>
      (await read(S.householdId, '2026-10-01', '2026-10-31', {}, now)).events.find((e) => e.manual?.eventId === id)?.status;
    expect(await status(NOW)).toBe('OVERDUE');
    expect(await status(day('2027-06-01'))).toBe('OVERDUE');
    await calendar.setOccurrence(S.householdId, id, day('2026-10-01'), { status: 'PAID' });
    expect(await status(day('2027-06-01'))).toBe('PAID');
  });

  it('creation is idempotent under concurrency, and amounts need a currency', async () => {
    const S = await setup('CAL-IDEM');
    const input = { title: 'IUC', startDate: day('2026-12-01'), amount: '120', currency: 'EUR', idempotencyKey: 'calendar-key-0001' };
    const results = await Promise.all([1, 2, 3, 4].map(() => calendar.createManual(S.householdId, input)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    await expect(calendar.createManual(S.householdId, { ...input, title: 'Outro' })).rejects.toBeInstanceOf(ConflictException);
    await expect(calendar.createManual(S.householdId, { title: 'x', startDate: day('2026-12-01'), amount: '5' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(read(S.householdId, '2026-01-01', '2027-12-31')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('8. isolation and filters', () => {
  it('household B sees nothing of A and cannot touch its events or people', async () => {
    const A = await setup('CAL-ISO-A');
    const B = await setup('CAL-ISO-B');
    const personA = (await people.create(A.householdId, { displayName: 'A' })).id;
    await A.bill('10', '2026-12-01');
    await recurring.create(A.householdId, {
      name: 'r',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2026-12-01'),
      expectedAmount: '1',
    });
    await benefits.create(A.householdId, { name: 'b', currency: 'EUR', expectedTopUpAmount: '1', expectedTopUpDay: 1 });
    await contracts.create(A.householdId, {
      providerId: A.providerId,
      name: 'c',
      currency: 'EUR',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    const card = await cards.create(A.householdId, { name: 'cr', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(A.householdId, {
      cardId: card.id,
      categoryId: A.expenseCategoryId,
      totalAmount: '30',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'p',
    });
    const { id } = await calendar.createManual(A.householdId, { title: 'privado', startDate: day('2026-12-01') });

    expect((await read(B.householdId)).events).toEqual([]);
    expect(new Set((await read(A.householdId)).events.map((e) => e.source)).size).toBe(8);
    for (const attempt of [
      () => calendar.getManual(B.householdId, id),
      () => calendar.updateManual(B.householdId, id, { title: 'x' }),
      () => calendar.setOccurrence(B.householdId, id, day('2026-12-01'), { status: 'PAID' }),
      () => calendar.createManual(B.householdId, { title: 'x', startDate: day('2026-12-01'), personId: personA }),
    ]) {
      await expect(attempt()).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('filters by person, source, status and currency, and totals follow the filter', async () => {
    const S = await setup('CAL-FILTER');
    const person = (await people.create(S.householdId, { displayName: 'P' })).id;
    await calendar.createManual(S.householdId, {
      title: 'meu',
      startDate: day('2026-12-01'),
      amount: '5',
      currency: 'EUR',
      personId: person,
    });
    await calendar.createManual(S.householdId, { title: 'de todos', startDate: day('2026-12-02'), amount: '7', currency: 'BRL' });
    await S.bill('10', '2026-11-01');

    expect((await read(S.householdId, '2026-11-01', '2026-12-31', { personId: person })).totalsByCurrency).toEqual([
      { currency: 'EUR', toPay: '5.000000', withoutAmount: 0 },
    ]);
    expect((await read(S.householdId, '2026-11-01', '2026-12-31', { currency: 'brl' })).events.map((e) => e.title)).toEqual(['de todos']);
    expect((await read(S.householdId, '2026-11-01', '2026-12-31', { status: 'OVERDUE' })).events.map((e) => e.source)).toEqual(['BILL']);
    expect((await read(S.householdId, '2026-11-01', '2026-12-31', { source: 'MANUAL' })).events).toHaveLength(2);
  });
});

describe('remove a manual event, with audit (#281)', () => {
  const REMOVE_NOW = new Date('2026-11-26T12:00:00Z');
  // Audit actors are user ids (UUID): fixed ones, so each assertion can name its author.
  const [ACTOR_1, ACTOR_2, ACTOR_3] = [newId(), newId(), newId()];

  it('removes a manual event with no paid occurrence, with its audit row, and touches no money', async () => {
    const S = await setup('CAL-DEL-OK');
    const { id } = await calendar.createManual(
      S.householdId,
      { title: 'Declaração de IRS', kind: 'TAX', startDate: day('2026-05-31'), frequency: 'ANNUAL' },
      ACTOR_1,
    );
    // A cancelled occurrence is an override too: removing the event removes it with the event.
    await calendar.setOccurrence(S.householdId, id, day('2026-05-31'), { status: 'CANCELLED' }, ACTOR_1);
    const before = await snapshot(S.householdId);

    await calendar.deleteManual(S.householdId, id, ACTOR_2);

    expect(await prisma.calendarEvent.count({ where: { id } })).toBe(0);
    expect(await prisma.calendarEventOverride.count({ where: { eventId: id } })).toBe(0);
    expect(await only(S.householdId, 'MANUAL')).toEqual([]);
    const removed = await prisma.auditEvent.findFirstOrThrow({
      where: { householdId: S.householdId, action: 'calendar.event_deleted', entityId: id },
    });
    expect(removed.actorId).toBe(ACTOR_2);
    expect(removed.occurredAt).toBeInstanceOf(Date);
    // Only the event and its audit row changed: no transaction, charge or balance.
    expect(await snapshot(S.householdId)).toEqual([before[0], before[1], before[2]! - 1, before[3]! + 1]);
  });

  it('refuses to remove an event with a paid occurrence, and says how to end the series instead', async () => {
    const S = await setup('CAL-DEL-PAID');
    const { id } = await calendar.createManual(S.householdId, {
      title: 'Seguro',
      kind: 'INSURANCE',
      startDate: day('2026-01-15'),
      frequency: 'ANNUAL',
    });
    await calendar.setOccurrence(S.householdId, id, day('2026-01-15'), { status: 'PAID' });

    const attempt = calendar.deleteManual(S.householdId, id);
    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    await expect(await refusalOf(attempt)).toMatch(/terminar a série/);
    expect(await prisma.calendarEvent.count({ where: { id } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { entityId: id, action: 'calendar.event_deleted' } })).toBe(0);
  });

  it('household B cannot remove or end the series of A’s event (404)', async () => {
    const A = await setup('CAL-DEL-ISO-A');
    const B = await setup('CAL-DEL-ISO-B');
    const { id } = await calendar.createManual(A.householdId, { title: 'Privado', kind: 'OTHER', startDate: day('2026-12-01') });

    await expect(calendar.deleteManual(B.householdId, id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(calendar.endSeries(B.householdId, id, REMOVE_NOW)).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.calendarEvent.count({ where: { id } })).toBe(1);
  });

  it('ends a series with paid occurrences: nothing after today is left, the past stays, and it is audited', async () => {
    const S = await setup('CAL-END');
    const { id } = await calendar.createManual(S.householdId, {
      title: 'Imposto anual',
      kind: 'TAX',
      startDate: day('2026-01-15'),
      frequency: 'ANNUAL',
    });
    await calendar.setOccurrence(S.householdId, id, day('2026-01-15'), { status: 'PAID' });
    expect((await only(S.householdId, 'MANUAL', '2026-01-01', '2027-01-31')).length).toBe(2);

    await calendar.endSeries(S.householdId, id, REMOVE_NOW, ACTOR_3);

    const left = await only(S.householdId, 'MANUAL', '2026-01-01', '2027-01-31');
    expect(left.map((e) => e.date)).toEqual(['2026-01-15']);
    const ended = await prisma.calendarEvent.findUniqueOrThrow({ where: { id } });
    expect(ended.endDate?.toISOString().slice(0, 10)).toBe('2026-11-26');
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { householdId: S.householdId, action: 'calendar.series_ended', entityId: id },
    });
    expect(audit.actorId).toBe(ACTOR_3);
  });

  it('ending a series that starts after today is refused: there is no future to end', async () => {
    const S = await setup('CAL-END-FUTURE');
    const { id } = await calendar.createManual(S.householdId, { title: 'Futuro', kind: 'OTHER', startDate: day('2027-03-01') });
    await expect(calendar.endSeries(S.householdId, id, REMOVE_NOW)).rejects.toBeInstanceOf(BadRequestException);
    expect((await prisma.calendarEvent.findUniqueOrThrow({ where: { id } })).endDate).toBeNull();
  });
});

describe('contract notice deadline (issue #276)', () => {
  it('derives the notice from the lock-in end, names it, moves with edits and disappears when the notice is removed', async () => {
    const N = await setup('CAL-NOTICE');
    const id = (
      await contracts.create(N.householdId, {
        providerId: N.providerId,
        name: 'Internet',
        currency: 'EUR',
        startDate: '2026-01-01',
        lockInUntil: '2027-03-31',
        noticePeriodDays: 30,
      })
    ).id;
    const notices = async () =>
      (await only(N.householdId, 'CONTRACT', '2026-11-01', '2027-07-31')).filter((e) => e.id === `contract:${id}:notice`);

    const [first] = await notices();
    expect(first).toMatchObject({ date: '2027-03-01', status: 'INFO', countsInTotal: false, outstanding: null });
    expect(first?.detail).toContain('30 dias antes do fim da fidelização');

    await contracts.update(N.householdId, id, {
      providerId: N.providerId,
      name: 'Internet',
      currency: 'EUR',
      startDate: '2026-01-01',
      lockInUntil: '2027-04-30',
      noticePeriodDays: 30,
    });
    expect((await notices()).map((e) => e.date)).toEqual(['2027-03-31']);

    await contracts.update(N.householdId, id, {
      providerId: N.providerId,
      name: 'Internet',
      currency: 'EUR',
      startDate: '2026-01-01',
      lockInUntil: '2027-04-30',
      noticePeriodDays: null,
    });
    expect(await notices()).toEqual([]);
    expect((await only(N.householdId, 'CONTRACT', '2026-11-01', '2027-07-31')).some((e) => e.id === `contract:${id}:lockin`)).toBe(true);
  });

  it('falls back to the contract end without a lock-in, and invents nothing without a notice period', async () => {
    const N = await setup('CAL-NOTICE-2');
    const withEnd = (
      await contracts.create(N.householdId, {
        providerId: N.providerId,
        name: 'Seguro',
        currency: 'EUR',
        startDate: '2026-01-01',
        endDate: '2027-06-30',
        noticePeriodDays: 60,
      })
    ).id;
    await contracts.create(N.householdId, {
      providerId: N.providerId,
      name: 'Sem prazo',
      currency: 'EUR',
      startDate: '2026-01-01',
      endDate: '2027-06-30',
    });

    const events = await only(N.householdId, 'CONTRACT', '2026-11-01', '2027-07-31');
    const notice = events.filter((e) => e.id.endsWith(':notice'));
    expect(notice.map((e) => [e.id, e.date])).toEqual([[`contract:${withEnd}:notice`, '2027-05-01']]);
    expect(notice[0]?.detail).toContain('o fim do contrato');
  });

  it('a deactivated contract stops showing its notice', async () => {
    const N = await setup('CAL-NOTICE-3');
    const id = (
      await contracts.create(N.householdId, {
        providerId: N.providerId,
        name: 'Ginásio',
        currency: 'EUR',
        startDate: '2026-01-01',
        endDate: '2027-06-30',
        noticePeriodDays: 30,
      })
    ).id;
    await contracts.update(N.householdId, id, {
      providerId: N.providerId,
      name: 'Ginásio',
      currency: 'EUR',
      startDate: '2026-01-01',
      endDate: '2027-06-30',
      noticePeriodDays: 30,
      isActive: false,
    });
    expect((await only(N.householdId, 'CONTRACT', '2026-11-01', '2027-07-31')).filter((e) => e.id.endsWith(':notice'))).toEqual([]);
  });
});

describe('deadline alerts (issue #28, C5)', () => {
  it('lists unpaid bills overdue or due within the look-ahead, and reads only', async () => {
    const S = await setup('CAL-ALERT');
    await S.bill('30', '2026-11-20');
    await S.bill('41', '2026-11-28');
    await S.bill('50', '2026-12-20');

    const before = await snapshot(S.householdId);
    const { items, today } = await calendar.deadlineAlerts(S.householdId, 7, { role: 'OWNER', personId: null }, NOW);
    expect(today).toBe('2026-11-26');
    expect(items.map((i) => [i.source, i.daysLeft, i.outstanding])).toEqual([
      ['BILL', -6, '30.000000'],
      ['BILL', 2, '41.000000'],
    ]);
    expect(items[0]).toMatchObject({ status: 'OVERDUE' });
    expect(await snapshot(S.householdId)).toEqual(before);

    expect((await calendar.deadlineAlerts(S.householdId, 0, { role: 'OWNER', personId: null }, NOW)).items.map((i) => i.daysLeft)).toEqual([
      -6,
    ]);
    expect((await calendar.deadlineAlerts(S.householdId, 7, { role: 'OWNER', personId: null }, NOW)).items.length).toBe(2);
  });

  it('never alerts a household about another household', async () => {
    const A = await setup('CAL-ALERT-A');
    const B = await setup('CAL-ALERT-B');
    await A.bill('10', '2026-11-27');
    expect((await calendar.deadlineAlerts(B.householdId, 7, { role: 'OWNER', personId: null }, NOW)).items).toEqual([]);
    expect((await calendar.deadlineAlerts(A.householdId, 7, { role: 'OWNER', personId: null }, NOW)).items).toHaveLength(1);
  });
});

describe('projection totals: incoming, outgoing and net (issue #533)', () => {
  it('nets expected income against expected outgoing money per month, and stays inside the household', async () => {
    const S = await setup('CAL-NET');
    await recurring.create(S.householdId, {
      name: 'Salário',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2027-01-25'),
      expectedAmount: '2000',
      accountId: S.bank,
      categoryId: S.incomeCategoryId,
    });
    await S.bill('750', '2027-01-15');
    const other = await setup('CAL-NET-B');
    await recurring.create(other.householdId, {
      name: 'Salário B',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: day('2027-01-25'),
      expectedAmount: '9999',
      accountId: other.bank,
      categoryId: other.incomeCategoryId,
    });

    const window = { from: day('2027-01-01'), to: day('2027-01-31') };
    const viewer = { role: 'OWNER' as const, personId: null };
    const projection = await calendar.projection(S.householdId, window, NOW, viewer);

    expect(projection.totals).toEqual([
      {
        month: '2027-01',
        currency: 'EUR',
        incoming: '2000.000000',
        incomingWithoutAmount: 0,
        outgoing: '750.000000',
        net: '1250.000000',
      },
    ]);
    const isolated = await calendar.projection(other.householdId, window, NOW, viewer);
    expect(isolated.totals).toEqual([expect.objectContaining({ incoming: '9999.000000', outgoing: '0.000000', net: '9999.000000' })]);
  });
});

describe('projection: realized is what the linked movement paid (financial audit, FIN-012)', () => {
  it('for a variable rule and for a fixed rule paid with another amount', async () => {
    const S = await setup('CAL-PAID');
    const rule = (name: string, expectedAmount?: string) =>
      recurring.create(S.householdId, {
        name,
        currency: 'EUR',
        frequency: 'MONTHLY',
        startDate: day('2026-11-25'),
        expectedAmount,
        accountId: S.bank,
      });
    for (const [name, expected, paid] of [
      ['Eletricidade', undefined, '87.40'],
      ['Renda', '800', '950.00'],
    ] as const) {
      const { id } = await rule(name, expected);
      const data = { id: newId(), ruleId: id, dueDate: day('2026-11-25'), expectedAmount: expected ?? null, currency: 'EUR' };
      const charge = await prisma.expectedCharge.upsert({
        where: { ruleId_dueDate: { ruleId: id, dueDate: data.dueDate } },
        create: data,
        update: {},
      });
      await recurring.matchCharge(S.householdId, charge.id, await S.debit(paid));
    }

    const projection = await calendar.projection(S.householdId, { from: day('2026-11-01'), to: day('2026-11-30') }, NOW, {
      role: 'OWNER',
      personId: null,
    });

    expect(add(...projection.rows.map((r) => r.realized)).toString()).toBe('1037.4');
    expect(add(...projection.rows.map((r) => r.planned)).toString()).toBe('800');
  });
});
