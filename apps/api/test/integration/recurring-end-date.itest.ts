/**
 * End date of a recurring rule (a cancelled subscription). Real PostgreSQL, synthetic data only.
 * Dates are relative to the household's today, so the test does not depend on when it runs.
 */
import { BadRequestException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/recurring/recurring.service';
import { RecurringController } from '../../src/recurring/recurring.controller';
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

    const dues = await expectedDueDates(rule.id);
    expect(dues.length).toBeGreaterThan(0);
    expect(dues.every((d) => d.getTime() <= end.getTime())).toBe(true);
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
    const shorter = addDays(today, 10);
    await recurring.update(H.householdId, rule.id, { endDate: shorter }, undefined);

    const dues = await expectedDueDates(rule.id);
    expect(dues.every((d) => d.getTime() <= shorter.getTime())).toBe(true);
    // The change is a cut, not a wipe: the start falls inside the new end, so it stays expected.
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

  it('NEXT_DUE keeps the first charge due on or after the date, and nothing after it', async () => {
    const H = await makeHousehold(prisma, 'REC-END-NEXT');
    const today = await householdToday(prisma, H.householdId);
    const cancelOn = addDays(today, 10);
    const rule = await recurring.create(H.householdId, {
      name: 'Assinatura até ao vencimento',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: cancelOn,
      endMode: 'NEXT_DUE',
    });

    const stored = (await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } })).endDate!;
    // The stored end is the charge that still goes out, after the cancellation date.
    expect(stored.getTime()).toBeGreaterThanOrEqual(cancelOn.getTime());
    const dues = await expectedDueDates(rule.id);
    expect(dues.some((d) => d.getTime() === stored.getTime())).toBe(true);
    expect(dues.every((d) => d.getTime() <= stored.getTime())).toBe(true);
  });

  it('the preview gives the same last charge that the saved rule stores', async () => {
    const H = await makeHousehold(prisma, 'REC-END-PREVIEW');
    const today = await householdToday(prisma, H.householdId);
    const cancelOn = addDays(today, 10);
    const controller = new RecurringController(recurring);
    const preview = controller.endPreview({
      startDate: formatIso(today),
      frequency: 'MONTHLY',
      dayOfMonth: undefined,
      endDate: formatIso(cancelOn),
      endMode: 'NEXT_DUE',
    });
    const rule = await recurring.create(H.householdId, {
      name: 'Pré-visualizada',
      expectedAmount: '15.99',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
      endDate: cancelOn,
      endMode: 'NEXT_DUE',
    });

    const stored = (await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } })).endDate!;
    expect(preview.lastChargeDate).toBe(formatIso(stored));
  });

  it('NEXT_DUE on an edit resolves the same way', async () => {
    const H = await makeHousehold(prisma, 'REC-END-NEXT-EDIT');
    const today = await householdToday(prisma, H.householdId);
    const rule = await recurring.create(H.householdId, {
      name: 'Editada até ao vencimento',
      expectedAmount: '9.90',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: today,
    });
    await recurring.update(H.householdId, rule.id, { endDate: addDays(today, 10), endMode: 'NEXT_DUE' }, undefined);

    const stored = (await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } })).endDate!;
    expect(stored.getTime()).toBeGreaterThanOrEqual(addDays(today, 10).getTime());
    const dues = await expectedDueDates(rule.id);
    expect(dues.some((d) => d.getTime() === stored.getTime())).toBe(true);
    expect(dues.every((d) => d.getTime() <= stored.getTime())).toBe(true);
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
