/**
 * End date of a recurring rule (a cancelled subscription). Real PostgreSQL, synthetic data only.
 * Dates are relative to the household's today, so the test does not depend on when it runs.
 */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { RecurringController } from '../../src/modules/finance/recurring/recurring.controller';
import { householdToday } from '../../src/shared/household-today';
import { addDays, formatIso } from '../../src/shared/dates';

const { prisma } = connect();
const recurring = new RecurringService(prisma);
const VIEWER = { role: 'OWNER', personId: null } as const;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function expectedDueDates(ruleId: string): Promise<Date[]> {
  const charges = await prisma.expectedCharge.findMany({ where: { ruleId, status: 'EXPECTED' }, select: { dueDate: true } });
  return charges.map((c) => c.dueDate).sort((a, b) => a.getTime() - b.getTime());
}

describe('recurring rule end date', () => {
  it('creates charges only up to the end date', async () => {
    const H = await makeHousehold(prisma, 'REC-END-CREATE');
    const today = await householdToday(prisma, H.householdId);
    const end = addDays(today, 60);
    const rule = await recurring.create(H.householdId, {
      name: 'Subscrição',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: end,
    });

    // Oracle: the same rule without an end date, cut at `end`. The capped rule must be exactly that prefix.
    const open = await recurring.create(H.householdId, {
      name: 'Subscrição sem fim',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: addDays(today, 365),
    });
    const expected = (await expectedDueDates(open.id)).map((d) => d.getTime()).filter((t) => t <= end.getTime());
    const dues = (await expectedDueDates(rule.id)).map((d) => d.getTime());
    expect(expected.length).toBeGreaterThan(0);
    expect(dues).toEqual(expected);
  });

  it('refuses an end date before the start date', async () => {
    const H = await makeHousehold(prisma, 'REC-END-BEFORE');
    const today = await householdToday(prisma, H.householdId);
    await expect(
      recurring.create(H.householdId, {
        name: 'Fim antes do início',
        expectedAmount: '10',
        currency: 'EUR',
        frequency: 'MONTHLY',
        startDate: today,
        endDate: addDays(today, -1),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('shortening the end date drops the charges after it, and keeps the ones inside', async () => {
    const H = await makeHousehold(prisma, 'REC-END-SHORTEN');
    const today = await householdToday(prisma, H.householdId);
    const rule = await recurring.create(H.householdId, {
      name: 'Cancelada',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: addDays(today, 90),
    });
    const before = (await expectedDueDates(rule.id)).map((d) => d.getTime());
    const shorter = addDays(today, 10);
    await recurring.update(H.householdId, rule.id, { endDate: shorter }, undefined);

    // Exact: the charges that fall on or before the new end are kept, in order, and nothing else is.
    const dues = (await expectedDueDates(rule.id)).map((d) => d.getTime());
    expect(dues).toEqual(before.filter((t) => t <= shorter.getTime()));
    expect(dues.length).toBeGreaterThan(0);
  });

  it('clearing the end date makes the rule open-ended again', async () => {
    const H = await makeHousehold(prisma, 'REC-END-CLEAR');
    const today = await householdToday(prisma, H.householdId);
    const rule = await recurring.create(H.householdId, {
      name: 'Reaberta',
      expectedAmount: '20',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: addDays(today, 10),
    });
    await recurring.update(H.householdId, rule.id, { endDate: null }, undefined);

    const stored = await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect(stored.endDate).toBeNull();
    const dues = await expectedDueDates(rule.id);
    expect(dues.some((d) => d.getTime() > addDays(today, 10).getTime())).toBe(true);
  });

  it('ADVANCE stops on the cancel date: no charge after it', async () => {
    const H = await makeHousehold(prisma, 'REC-END-ADV');
    const today = await householdToday(prisma, H.householdId);
    const cancelOn = addDays(today, 40);
    await recurring.create(H.householdId, {
      name: 'Assinatura paga no início',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: cancelOn,
      billingTiming: 'ADVANCE',
    });

    const rule = await prisma.recurringRule.findFirstOrThrow({ where: { householdId: H.householdId } });
    expect(rule.endDate?.getTime()).toBe(cancelOn.getTime());
    const dues = await expectedDueDates(rule.id);
    expect(dues.length).toBeGreaterThan(0);
    expect(dues.every((d) => d.getTime() <= cancelOn.getTime())).toBe(true);
  });

  it('ARREARS pre-fills the final charge with the days used: 21 of 30 days of 15.99 is 11.19', async () => {
    const H = await makeHousehold(prisma, 'REC-END-ARR');
    const rule = await recurring.create(H.householdId, {
      name: 'Conta paga no fim',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date('2026-01-20'),
      endDate: new Date('2026-02-10'),
      billingTiming: 'ARREARS',
    });

    const stored = await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect(formatIso(stored.endDate!)).toBe('2026-02-10');
    const final = await prisma.expectedCharge.findUniqueOrThrow({
      where: { ruleId_dueDate: { ruleId: rule.id, dueDate: new Date('2026-02-20') } },
    });
    expect(final.expectedAmount?.toString()).toBe('11.19');
  });

  it('ARREARS cancelled on a due date has no estimate: the period was used in full', async () => {
    const H = await makeHousehold(prisma, 'REC-END-ARR-FULL');
    const rule = await recurring.create(H.householdId, {
      name: 'Cancelada no próprio vencimento',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date('2026-01-20'),
      endDate: new Date('2026-02-20'),
      billingTiming: 'ARREARS',
    });

    const stored = await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect(formatIso(stored.endDate!)).toBe('2026-02-20');
    const estimated = await prisma.expectedCharge.count({
      where: { ruleId: rule.id, expectedAmount: { not: new Prisma.Decimal('15.99') } },
    });
    expect(estimated).toBe(0);
  });

  it('the owner can correct the pre-filled final charge before saving', async () => {
    const H = await makeHousehold(prisma, 'REC-END-ARR-EDIT');
    const rule = await recurring.create(H.householdId, {
      name: 'Valor corrigido',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date('2026-01-20'),
      endDate: new Date('2026-02-10'),
      billingTiming: 'ARREARS',
      endEstimate: '10.00',
    });

    const final = await prisma.expectedCharge.findUniqueOrThrow({
      where: { ruleId_dueDate: { ruleId: rule.id, dueDate: new Date('2026-02-20') } },
    });
    expect(final.expectedAmount?.toString()).toBe('10');
  });

  it('the preview gives the same last charge and amount that the saved rule stores', async () => {
    const H = await makeHousehold(prisma, 'REC-END-PREVIEW');
    const controller = new RecurringController(recurring);
    const preview = controller.endPreview({
      startDate: '2026-01-20',
      frequency: 'MONTHLY',
      dayOfMonth: undefined,
      endDate: '2026-02-10',
      billingTiming: 'ARREARS',
      expectedAmount: '15.99',
    });
    expect(preview).toEqual({ lastChargeDate: '2026-02-20', estimatedAmount: '11.19' });

    const rule = await recurring.create(H.householdId, {
      name: 'Pré-visualizada',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date('2026-01-20'),
      endDate: new Date('2026-02-10'),
      billingTiming: 'ARREARS',
    });
    const final = await prisma.expectedCharge.findUniqueOrThrow({
      where: { ruleId_dueDate: { ruleId: rule.id, dueDate: new Date(preview.lastChargeDate) } },
    });
    expect(final.expectedAmount?.toString()).toBe(preview.estimatedAmount);
  });

  it('an ARREARS end set on an edit pre-fills the final charge, and clearing it restores the amount', async () => {
    const H = await makeHousehold(prisma, 'REC-END-ARR-UPDATE');
    const rule = await recurring.create(H.householdId, {
      name: 'Editada no fim',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date('2026-01-20'),
    });
    await recurring.update(H.householdId, rule.id, { endDate: new Date('2026-02-10'), billingTiming: 'ARREARS' }, undefined);
    const final = () =>
      prisma.expectedCharge.findUniqueOrThrow({
        where: { ruleId_dueDate: { ruleId: rule.id, dueDate: new Date('2026-02-20') } },
      });
    expect((await final()).expectedAmount?.toString()).toBe('11.19');

    await recurring.update(H.householdId, rule.id, { endDate: null }, undefined);
    expect((await final()).expectedAmount?.toString()).toBe('15.99');
  });

  it('the list shows the end date as a day, or null when there is none', async () => {
    const H = await makeHousehold(prisma, 'REC-END-LIST');
    const today = await householdToday(prisma, H.householdId);
    const end = addDays(today, 30);
    await recurring.create(H.householdId, {
      name: 'Com fim',
      expectedAmount: '5',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: end,
    });
    await recurring.create(H.householdId, {
      name: 'Sem fim',
      expectedAmount: '5',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
    });

    const items = await recurring.list(H.householdId, VIEWER);
    expect(items.find((r) => r.name === 'Com fim')).toMatchObject({ endDate: formatIso(end) });
    expect(items.find((r) => r.name === 'Sem fim')).toMatchObject({ endDate: null });
  });
});
