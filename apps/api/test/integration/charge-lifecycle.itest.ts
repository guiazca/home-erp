/**
 * Life cycle of recurring rules and one charge per period (QA-001 CON-002,
 * CON-009, DOM-001, DOM-002, DOM-003, DOM-005; owner decision D10).
 * Real PostgreSQL, synthetic data only. "Today" is pinned in every scenario.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const recurring = new RecurringService(prisma);
const calendar = new CalendarService(prisma);

const ROUNDS = 12;

beforeAll(async () => {
  await prisma.$connect();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const setToday = (s: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${s}T12:00:00.000Z`));
};

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '5000',
      openingBalanceDate: day('2025-01-01'),
    })
  ).id;
  const input = (over: Partial<Parameters<RecurringService['create']>[1]> = {}) => ({
    name: 'Renda',
    accountId: bank,
    categoryId: H.expenseCategoryId,
    expectedAmount: '800',
    currency: 'EUR',
    frequency: 'MONTHLY' as const,
    dayOfMonth: 20,
    startDate: day('2025-01-01'),
    ...over,
  });
  const rule = async (over: Partial<Parameters<RecurringService['create']>[1]> = {}) => (await recurring.create(h, input(over))).id;
  const charges = (ruleId: string) => prisma.expectedCharge.findMany({ where: { ruleId }, orderBy: { dueDate: 'asc' } });
  const dates = async (ruleId: string) => (await charges(ruleId)).map((c) => iso(c.dueDate));
  const chargeAt = async (ruleId: string, date: string) => {
    const found = (await charges(ruleId)).find((c) => iso(c.dueDate) === date);
    if (!found) throw new Error(`no charge on ${date}: ${(await dates(ruleId)).join(' ')}`);
    return found;
  };
  const pay = async (chargeId: string, date: string) => {
    const t = await transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount: '800',
      currency: 'EUR',
      date: day(date),
      description: 'Pagamento',
    });
    await recurring.matchCharge(h, chargeId, t.id);
    return t;
  };
  /** Calendar events of one rule in a window, as the screen and the dashboard see them. */
  const events = async (ruleId: string, from: string, to: string) =>
    (await calendar.events(h, { from: day(from), to: day(to) }, new Date(), { role: 'OWNER', personId: null })).events
      .filter((e) => e.id.startsWith(`recurring:${ruleId}:`))
      .map((e) => `${e.date} ${e.status}`);
  return { ...H, h, bank, input, rule, charges, dates, chargeAt, pay, events };
}

/** Independent oracle for monthly rules: no month has two charges. */
function expectOnePerMonth(dates: string[]) {
  const months = dates.map((d) => d.slice(0, 7));
  expect(months, dates.join(' ')).toEqual([...new Set(months)]);
}

describe('DOM-001: a settled or discarded period never comes back', () => {
  for (const decision of ['paid', 'discarded'] as const) {
    for (const newDay of [28, 15]) {
      it(`${decision}, then the day moves to ${newDay}`, async () => {
        setToday('2026-11-10');
        const w = await world(`LIFE-001-${decision}-${newDay}`);
        const id = await w.rule();
        const november = await w.chargeAt(id, '2026-11-20');
        if (decision === 'paid') await w.pay(november.id, '2026-11-10');
        else await recurring.dismissCharge(w.h, november.id, 'não vem');
        await recurring.update(w.h, id, { dayOfMonth: newDay });

        const after = await w.dates(id);
        expectOnePerMonth(after);
        expect(after[0]).toBe('2026-11-20');
        expect(after[1]).toBe(`2026-12-${newDay}`);
        const status = decision === 'paid' ? 'PAID' : 'CANCELLED';
        expect(await w.events(id, '2026-11-01', '2026-11-30')).toEqual([`2026-11-20 ${status}`]);
        // A window that leaves the settled date out must not project the new day either.
        expect(await w.events(id, '2026-11-21', '2026-11-30')).toEqual([]);
        expect(await w.events(id, '2026-11-11', '2026-11-19')).toEqual([]);
      });
    }
  }

  it('an overdue unpaid charge does not get a second row in its month', async () => {
    setToday('2026-11-01');
    const w = await world('LIFE-001-OVERDUE');
    const id = await w.rule({ dayOfMonth: 5 });
    setToday('2026-11-10');
    await recurring.update(w.h, id, { dayOfMonth: 25 });
    const after = await w.dates(id);
    expectOnePerMonth(after);
    expect(after.slice(0, 2)).toEqual(['2026-11-05', '2026-12-25']);
    expect(await w.events(id, '2026-11-01', '2026-11-30')).toEqual(['2026-11-05 OVERDUE']);
  });
});

describe('DOM-002 / D10: pausing keeps what is already due', () => {
  it('keeps overdue and due-today charges, removes the future ones, and keeps them payable', async () => {
    setToday('2026-10-01');
    const w = await world('LIFE-002');
    const id = await w.rule({ dayOfMonth: 10 });
    setToday('2026-11-10');
    const october = await w.chargeAt(id, '2026-10-10');
    const today = await w.chargeAt(id, '2026-11-10');

    await recurring.update(w.h, id, { isActive: false });
    expect(await w.dates(id)).toEqual(['2026-10-10', '2026-11-10']);
    expect((await w.charges(id)).map((c) => c.id)).toEqual([october.id, today.id]);
    expect(await recurring.generateCharges(w.h, id)).toBe(0);
    expect(await w.events(id, '2026-10-01', '2026-12-31')).toEqual(['2026-10-10 OVERDUE', '2026-11-10 FORECAST']);

    await w.pay(october.id, '2026-11-10');
    await recurring.dismissCharge(w.h, today.id, 'acordado com o senhorio');
    expect((await w.charges(id)).map((c) => c.status)).toEqual(['MATCHED', 'DISMISSED']);
  });

  it('resuming does not invent the months of the pause and keeps what was preserved', async () => {
    setToday('2026-10-01');
    const w = await world('LIFE-002-RESUME');
    const id = await w.rule({ dayOfMonth: 10 });
    setToday('2026-10-15');
    await recurring.update(w.h, id, { isActive: false });
    setToday('2027-03-12');
    await recurring.update(w.h, id, { isActive: true });
    await recurring.generateCharges(w.h, id);
    expect(await w.dates(id)).toEqual(['2026-10-10', '2027-04-10', '2027-05-10', '2027-06-10', '2027-07-10', '2027-08-10', '2027-09-10']);
  });
});

describe('DOM-003: changing the day keeps the current period', () => {
  const cases: Array<[number, string]> = [
    [5, '2026-11-20'], // already past: the current charge keeps its date
    [9, '2026-11-20'],
    [10, '2026-11-10'], // today is still to come
    [25, '2026-11-25'],
  ];
  it.each(cases)('from day 20 to day %i on 10 November', async (newDay, november) => {
    setToday('2026-11-10');
    const w = await world(`LIFE-003-${newDay}`);
    const id = await w.rule();
    const before = await w.chargeAt(id, '2026-11-20');
    await recurring.update(w.h, id, { dayOfMonth: newDay });
    const after = await w.charges(id);
    expectOnePerMonth(after.map((c) => iso(c.dueDate)));
    expect(iso(after[0]!.dueDate)).toBe(november);
    if (november === '2026-11-20') expect(after[0]!.id).toBe(before.id);
    expect(iso(after[1]!.dueDate)).toBe(`2026-12-${String(newDay).padStart(2, '0')}`);
    expect((await w.events(id, '2026-11-01', '2026-11-30')).map((e) => e.slice(0, 10))).toEqual([november]);
  });

  it('changing to a rarer frequency keeps the charge of the current month', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-003-ANNUAL');
    const id = await w.rule();
    await recurring.update(w.h, id, { frequency: 'ANNUAL' });
    // Anchored on January (the start date): the next one is January 2027.
    expect((await w.dates(id)).slice(0, 3)).toEqual(['2026-11-20', '2027-01-20', '2028-01-20']);
  });

  it('a weekly rule keeps its dates when only the day of the month is edited', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-003-WEEKLY');
    const id = await w.rule({ frequency: 'WEEKLY', startDate: day('2026-11-04') });
    const before = (await w.charges(id)).map((c) => c.id);
    await recurring.update(w.h, id, { dayOfMonth: 3 });
    expect((await w.charges(id)).map((c) => c.id)).toEqual(before);
  });

  it('from weekly to monthly leaves no weekly charge that was not due yet', async () => {
    setToday('2026-11-01');
    const w = await world('LIFE-003-W2M');
    const id = await w.rule({ frequency: 'WEEKLY', startDate: day('2026-11-02'), dayOfMonth: undefined });
    setToday('2026-11-10');
    await recurring.update(w.h, id, { frequency: 'MONTHLY' });
    expect((await w.dates(id)).slice(0, 3)).toEqual(['2026-11-02', '2026-11-09', '2026-12-02']);
  });

  it('a new amount applies to the charges still to come, not to what was already due', async () => {
    setToday('2026-10-01');
    const w = await world('LIFE-AMOUNT');
    const id = await w.rule();
    setToday('2026-11-10');
    await recurring.update(w.h, id, { expectedAmount: '900' });
    const amounts = (await w.charges(id)).slice(0, 3).map((c) => `${iso(c.dueDate)} ${c.expectedAmount!.toFixed(2)}`);
    expect(amounts).toEqual(['2026-10-20 800.00', '2026-11-20 900.00', '2026-12-20 900.00']);
  });
});

describe('DOM-005: a long stop leaves no hole', () => {
  it('generates every period missed since the latest charge, once, and they can be reported', async () => {
    setToday('2026-01-02');
    const w = await world('LIFE-005');
    const id = await w.rule({ dayOfMonth: 5 });
    setToday('2026-11-10');
    await Promise.all([recurring.generateCharges(w.h, id), recurring.generateCharges(w.h, id)]);
    await recurring.generateCharges(w.h, id);
    const months = Array.from({ length: 17 }, (_, i) => {
      const date = new Date(Date.UTC(2026, i, 5));
      return iso(date);
    });
    // January to November 2026 and the six to come (December to May 2027).
    expect(await w.dates(id)).toEqual(months);
    expect(await recurring.detectMissingCharges(w.h)).toBe(10);
  });

  it('weekly rules too: eight weeks without a run', async () => {
    setToday('2026-09-01');
    const w = await world('LIFE-005-WEEKLY');
    const id = await w.rule({ frequency: 'WEEKLY', startDate: day('2026-09-02') });
    setToday('2026-11-10');
    await recurring.generateCharges(w.h, id);
    const dates = await w.dates(id);
    for (let i = 1; i < dates.length; i++) {
      expect((day(dates[i]!).getTime() - day(dates[i - 1]!).getTime()) / 86_400_000, dates.join(' ')).toBe(7);
    }
    expect(dates.at(-1)).toBe('2026-12-16');
  });

  it('an edit made before the first run after the stop does not lose the missed periods', async () => {
    setToday('2026-01-02');
    const w = await world('LIFE-005-EDIT');
    const id = await w.rule({ dayOfMonth: 5 });
    setToday('2026-11-10');
    await recurring.update(w.h, id, { isActive: false });
    const dates = await w.dates(id);
    expect(dates.at(-1)).toBe('2026-11-05');
    expect(dates).toHaveLength(11);
  });

  it('beyond the limit keeps the most recent periods and says so in the log', async () => {
    setToday('2026-01-02');
    const w = await world('LIFE-005-LIMIT');
    const id = await w.rule({ frequency: 'WEEKLY', startDate: day('2026-01-05') });
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    setToday('2037-01-02');
    await recurring.generateCharges(w.h, id);
    const past = (await w.dates(id)).filter((d) => d < '2037-01-02');
    expect(past).toHaveLength(6 + 520);
    expect(past.at(-1)).toBe('2036-12-29');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('charge_catch_up_truncated'));
  });
});

describe('CON-002: twin rules cannot be created in parallel', () => {
  it('eight identical requests leave one rule with six charges', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C002');
    for (let round = 0; round < 5; round++) {
      const name = `Renda ${round}`;
      const results = await Promise.allSettled(Array.from({ length: 8 }, () => recurring.create(w.h, w.input({ name }))));
      expect(
        results.filter((r) => r.status === 'fulfilled'),
        `round ${round}`,
      ).toHaveLength(1);
      for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ status: 409 });
      const rules = await prisma.recurringRule.findMany({ where: { householdId: w.h, name }, include: { charges: true } });
      expect(rules).toHaveLength(1);
      expect(rules[0]!.charges).toHaveLength(6);
    }
  });

  it('spaces around the name do not make a different rule', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C002-TRIM');
    const results = await Promise.allSettled([
      recurring.create(w.h, w.input({ name: 'Renda ' })),
      recurring.create(w.h, w.input({ name: ' Renda' })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(recurring.create(w.h, w.input({ name: 'Renda  ' }))).rejects.toMatchObject({ status: 409 });
    expect((await prisma.recurringRule.findMany({ where: { householdId: w.h } })).map((r) => r.name)).toEqual(['Renda']);
    await expect(recurring.create(w.h, w.input({ name: '   ' }))).rejects.toMatchObject({ status: 400 });
  });

  it('two renames to the same name, or two reactivations of twins, leave one active', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C002-EDIT');
    for (let round = 0; round < 6; round++) {
      const a = await w.rule({ name: `A${round}` });
      const b = await w.rule({ name: `B${round}` });
      await Promise.allSettled([
        recurring.update(w.h, a, { name: `Igual ${round}` }),
        recurring.update(w.h, b, { name: `Igual ${round}` }),
      ]);
      expect(await prisma.recurringRule.count({ where: { householdId: w.h, name: `Igual ${round}`, isActive: true } })).toBe(1);

      const c = await w.rule({ name: `Gémea ${round}` });
      await recurring.update(w.h, c, { isActive: false });
      const d = await w.rule({ name: `Gémea ${round}` });
      await recurring.update(w.h, d, { isActive: false });
      await Promise.allSettled([recurring.update(w.h, c, { isActive: true }), recurring.update(w.h, d, { isActive: true })]);
      expect(await prisma.recurringRule.count({ where: { householdId: w.h, name: `Gémea ${round}`, isActive: true } })).toBe(1);
    }
  });
});

describe('CON-009: generating and editing take turns', () => {
  it('two edits of the day in parallel leave one charge per month, on the final day', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C009-EDITS');
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.rule({ name: `R${round}` });
      await Promise.all([recurring.update(w.h, id, { dayOfMonth: 12 }), recurring.update(w.h, id, { dayOfMonth: 27 })]);
      const final = (await prisma.recurringRule.findUniqueOrThrow({ where: { id } })).dayOfMonth!;
      const after = await w.dates(id);
      expectOnePerMonth(after);
      expect(
        after.map((d) => Number(d.slice(8))),
        `round ${round}: ${after.join(' ')}`,
      ).toEqual(after.map(() => final));
    }
  });

  it('generating against an edit or a pause leaves neither duplicates nor future charges on a paused rule', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C009-GEN');
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.rule({ name: `G${round}` });
      await prisma.expectedCharge.deleteMany({ where: { ruleId: id, dueDate: { gt: day('2026-11-30') } } });
      const pause = round % 2 === 0;
      await Promise.all([
        recurring.generateCharges(w.h, id),
        recurring.generateCharges(w.h, id),
        recurring.update(w.h, id, pause ? { isActive: false } : { dayOfMonth: 27 }),
        recurring.generateCharges(w.h, id),
      ]);
      const after = await w.dates(id);
      if (pause) expect(after, `round ${round}`).toEqual([]);
      else {
        expectOnePerMonth(after);
        expect(
          after.every((d) => d.endsWith('-27')),
          `round ${round}: ${after.join(' ')}`,
        ).toBe(true);
      }
    }
  });
});

describe('CON-009: generation waits for an edit in progress', () => {
  it('reads the rule only after the edit commits, so a pause in flight leaves nothing behind', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-C009-HELD');
    const id = await w.rule();
    await prisma.expectedCharge.deleteMany({ where: { ruleId: id } });

    let commit!: () => void;
    let held!: () => void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    const release = new Promise<void>((resolve) => (commit = resolve));
    // An edit half way: the rule is already paused, not yet committed.
    const edit = prisma.$transaction(async (tx) => {
      await tx.recurringRule.update({ where: { id }, data: { isActive: false } });
      held();
      await release;
    });
    await holding;
    let finished = false;
    const generation = recurring.generateCharges(w.h, id).then((n) => ((finished = true), n));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const finishedDuringEdit = finished;
    commit();
    await edit;
    expect(await generation).toBe(0);
    expect(finishedDuringEdit).toBe(false);
    expect(await w.charges(id)).toEqual([]);
  });
});

describe('isolation', () => {
  it('another household can neither edit nor generate, and nothing changes', async () => {
    setToday('2026-11-10');
    const w = await world('LIFE-ISO-A');
    const other = await world('LIFE-ISO-B');
    const id = await w.rule();
    const before = await w.charges(id);
    await expect(recurring.update(other.h, id, { isActive: false })).rejects.toMatchObject({ status: 404 });
    await expect(recurring.generateCharges(other.h, id)).rejects.toMatchObject({ status: 404 });
    expect(await w.charges(id)).toEqual(before);
    // The duplicate check is per household.
    await expect(other.rule()).resolves.toEqual(expect.any(String));
  });
});
