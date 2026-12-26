import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CardsService } from './cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const statement = (id: string, start: string, over: Record<string, string> = {}) => ({
  id,
  periodStart: d(start),
  periodEnd: d(start),
  closingDate: d(start),
  dueDate: d(start),
  totalAmount: new Prisma.Decimal(over.total ?? '0'),
  paidAmount: new Prisma.Decimal(over.paid ?? '0'),
  creditBroughtForward: new Prisma.Decimal(over.credit ?? '0'),
  creditApplied: new Prisma.Decimal('0'),
  currency: 'EUR',
  status: 'OPEN',
});

// Voiding an installment purchase leaves the statements of its future cycles with nothing on them.
describe('CardsService.listStatements', () => {
  it('leaves out future cycles with nothing on them, and keeps everything else', async () => {
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
      card: { findFirst: vi.fn(() => Promise.resolve({ id: 'card' })) },
      cardStatement: {
        findMany: vi.fn(() =>
          Promise.resolve([
            statement('future-empty', '2027-02-09'),
            statement('future-charged', '2027-01-09', { total: '10' }),
            statement('future-credit', '2027-01-08', { credit: '5' }),
            statement('future-paid', '2027-01-07', { paid: '5' }),
            statement('current-empty', '2026-12-09'),
            statement('past-empty', '2026-10-09'),
          ]),
        ),
      },
    };
    const service = new CardsService(prisma as unknown as PrismaService);

    const list = await service.listStatements('household-id', 'card', { role: 'OWNER' }, new Date('2026-12-26T12:00:00Z'));

    expect(list.map((s) => s.id)).toEqual(['future-charged', 'future-credit', 'future-paid', 'current-empty', 'past-empty']);
  });
});
