import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AccountsService } from './accounts.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const ACCOUNT = '00000000-0000-4000-8000-0000000000c1';
const SAVED_AT = new Date('2026-12-24T10:00:00.000Z');

/** A household account whose stored updatedAt is SAVED_AT; `lock` records the row lock taken inside the transaction. */
function makeService() {
  const lock = vi.fn(() => Promise.resolve([]));
  const accountUpdate = vi.fn(({ data }: { data: Record<string, unknown> }) => ({ id: ACCOUNT, ...data }));
  const tx = {
    $queryRaw: lock,
    financialAccount: {
      update: accountUpdate,
      findFirst: vi.fn(() => Promise.resolve({ updatedAt: SAVED_AT })),
    },
    auditEvent: { create: vi.fn() },
  };
  const row = {
    id: ACCOUNT,
    householdId: HOUSEHOLD,
    type: 'CHECKING',
    holderPersonId: null,
    currency: 'EUR',
    openingBalance: '0',
    updatedAt: SAVED_AT,
  };
  const prisma = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve(row)) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new AccountsService(prisma as unknown as PrismaService), lock, accountUpdate };
}

describe('AccountsService optimistic concurrency (FIN-10)', () => {
  it('refuses a stale form whose version differs by half a second (no clock-drift tolerance)', async () => {
    const { service, accountUpdate } = makeService();
    const stale = new Date(SAVED_AT.getTime() + 500).toISOString();

    await expect(service.update(HOUSEHOLD, ACCOUNT, { name: 'x', expectedUpdatedAt: stale })).rejects.toBeInstanceOf(ConflictException);
    expect(accountUpdate).not.toHaveBeenCalled();
  });

  it('accepts the exact version and takes the row lock before comparing and writing', async () => {
    const { service, lock, accountUpdate } = makeService();

    await service.update(HOUSEHOLD, ACCOUNT, { name: 'x', expectedUpdatedAt: SAVED_AT.toISOString() });

    expect(lock).toHaveBeenCalled();
    expect(accountUpdate).toHaveBeenCalledOnce();
  });

  it('refuses a version that is not a real timestamp, instead of skipping the check', async () => {
    const { service, accountUpdate } = makeService();

    await expect(service.update(HOUSEHOLD, ACCOUNT, { name: 'x', expectedUpdatedAt: 'not-a-date' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(accountUpdate).not.toHaveBeenCalled();
  });
});
