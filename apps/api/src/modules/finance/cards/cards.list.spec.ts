import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CardsService } from './cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * Each card's debt comes from its own account's movements. The sums are read
 * in one grouped query; this pins that each card gets its own total.
 */
describe('CardsService.list balances', () => {
  it('gives each card the sum of its own account only', async () => {
    const prisma = {
      card: {
        findMany: vi.fn(() =>
          Promise.resolve([
            {
              id: 'card-a',
              accountId: 'acc-a',
              name: 'A',
              lastFour: null,
              currency: 'EUR',
              issuerCountry: null,
              institution: null,
              paymentAccount: null,
              creditLimit: new Prisma.Decimal('1000'),
              closingDay: 5,
              dueDay: 20,
              status: 'ACTIVE',
              account: { id: 'acc-a', openingBalance: new Prisma.Decimal('0'), holderPersonId: null },
            },
            {
              id: 'card-b',
              accountId: 'acc-b',
              name: 'B',
              lastFour: null,
              currency: 'EUR',
              issuerCountry: null,
              institution: null,
              paymentAccount: null,
              creditLimit: null,
              closingDay: 5,
              dueDay: 20,
              status: 'ACTIVE',
              account: { id: 'acc-b', openingBalance: new Prisma.Decimal('-10'), holderPersonId: null },
            },
          ]),
        ),
      },
      posting: {
        groupBy: vi.fn(() =>
          Promise.resolve([
            { accountId: 'acc-a', _sum: { amount: new Prisma.Decimal('-250') } },
            { accountId: 'acc-b', _sum: { amount: new Prisma.Decimal('-40') } },
          ]),
        ),
      },
    };
    const service = new CardsService(prisma as unknown as PrismaService);

    const [a, b] = await service.list('household-id', { role: 'OWNER' });

    expect(a).toMatchObject({ id: 'card-a', currentDebt: '250.000000', availableLimit: '750.000000' });
    expect(b).toMatchObject({ id: 'card-b', currentDebt: '50.000000', creditBalance: '0.000000' });
    expect(prisma.posting.groupBy).toHaveBeenCalledOnce();
  });
});
