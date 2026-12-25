import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { BenefitCardsService } from './benefit-cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { AccountsService } from '../accounts/accounts.service';

/**
 * Regression: a PATCH that changes only the validity alert window was ignored.
 * `update` decided whether to write the card settings from a list of keys that
 * left `validityAlertDays` out, so the change never reached the account.
 */
function buildService(storedSettings: Record<string, unknown>) {
  const accountsUpdate = vi.fn((_householdId: string, _id: string, _input: unknown, _actorId?: string) =>
    Promise.resolve({ id: 'card-id' }),
  );
  const prisma = {
    financialAccount: {
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: 'card-id',
          name: 'Meal card',
          currency: 'EUR',
          openingBalance: new Prisma.Decimal(0),
          extraIdentifiers: storedSettings,
          updatedAt: new Date('2026-12-01T10:00:00.000Z'),
        }),
      ),
    },
  };
  const service = new BenefitCardsService(
    prisma as unknown as PrismaService,
    {} as LedgerService,
    { update: accountsUpdate } as unknown as AccountsService,
  );
  return { service, accountsUpdate };
}

describe('BenefitCardsService.update', () => {
  it('stores a changed validity alert window on its own', async () => {
    const { service, accountsUpdate } = buildService({ lastFour: '1234' });

    await service.update('household-id', 'card-id', { validityAlertDays: 45 }, 'actor-id');

    expect(accountsUpdate).toHaveBeenCalledOnce();
    const sent = accountsUpdate.mock.calls[0]![2] as { extraIdentifiers?: Record<string, unknown> };
    expect(sent.extraIdentifiers).toEqual({ lastFour: '1234', validityAlertDays: 45 });
  });

  it('asks the account layer to refuse the write when the settings changed since they were read', async () => {
    const { service, accountsUpdate } = buildService({ lastFour: '1234' });

    await service.update('household-id', 'card-id', { validityAlertDays: 45 }, 'actor-id');

    const sent = accountsUpdate.mock.calls[0]![2] as { expectedUpdatedAt?: string };
    expect(sent.expectedUpdatedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('keeps the stored settings when a patch names no settings', async () => {
    const { service, accountsUpdate } = buildService({ lastFour: '1234', validityAlertDays: 30 });

    await service.update('household-id', 'card-id', { name: 'Renamed card' }, 'actor-id');

    const sent = accountsUpdate.mock.calls[0]![2] as { extraIdentifiers?: unknown };
    expect(sent.extraIdentifiers).toBeUndefined();
  });
});
