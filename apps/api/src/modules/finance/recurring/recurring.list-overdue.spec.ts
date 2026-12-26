import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// The list and the calendar must agree on what is overdue: due before the household's today.
describe('RecurringService.list overdue charges', () => {
  it('flags a charge due before the household today, and no other', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
    const charge = (id: string, due: string) => ({ id, dueDate: d(due), expectedAmount: null, status: 'EXPECTED' });
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
      recurringRule: {
        findMany: vi.fn(() =>
          Promise.resolve([
            {
              id: 'r1',
              name: 'Rule',
              expectedAmount: null,
              variancePercent: new Prisma.Decimal('10'),
              startDate: d('2026-09-05'),
              endDate: null,
              category: null,
              account: null,
              charges: [charge('old', '2026-12-25'), charge('today', '2026-12-26'), charge('next', '2027-01-05')],
            },
          ]),
        ),
      },
      expectedCharge: { groupBy: vi.fn(() => Promise.resolve([])) },
    };
    const service = new RecurringService(prisma as unknown as PrismaService);

    const [rule] = await service.list('household-id', { role: 'OWNER' });

    expect(rule!.nextCharges.map((c) => [c.id, c.overdue])).toEqual([
      ['old', true],
      ['today', false],
      ['next', false],
    ]);
    vi.useRealTimers();
  });
});
