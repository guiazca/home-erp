import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AccountsService } from './accounts.service';
import type { PrismaService } from '../prisma/prisma.service';

interface Where {
  where: { id: string; householdId: string };
}
interface UpdateArgs {
  data: Record<string, unknown>;
}

const HOUSEHOLD_A = '00000000-0000-4000-8000-00000000000a';
const MEMBERSHIP_B = '00000000-0000-4000-8000-0000000000b1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000c1';

function makeService(opts: { membershipHouseholds: Record<string, string> }) {
  const membershipFind = vi.fn(({ where }: Where) =>
    opts.membershipHouseholds[where.id] === where.householdId ? { id: where.id } : null,
  );
  const accountUpdate = vi.fn(({ data }: UpdateArgs) => ({ id: ACCOUNT, ...data }));
  const tx = { financialAccount: { update: accountUpdate }, auditEvent: { create: vi.fn() } };
  const prisma = {
    householdMembership: { findFirst: membershipFind },
    financialAccount: { findFirst: vi.fn(() => ({ id: ACCOUNT })) },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new AccountsService(prisma as unknown as PrismaService), membershipFind, accountUpdate };
}

describe('AccountsService owner', () => {
  it('sets an owner from the same household, filtering by household', async () => {
    const { service, membershipFind, accountUpdate } = makeService({
      membershipHouseholds: { [MEMBERSHIP_B]: HOUSEHOLD_A },
    });
    await service.update(HOUSEHOLD_A, ACCOUNT, { ownerMembershipId: MEMBERSHIP_B });
    expect(membershipFind.mock.calls[0]![0].where).toEqual({ id: MEMBERSHIP_B, householdId: HOUSEHOLD_A });
    expect(accountUpdate.mock.calls[0]![0].data.ownerMembershipId).toBe(MEMBERSHIP_B);
  });

  it('rejects an owner from another household (isolation)', async () => {
    const { service, accountUpdate } = makeService({
      membershipHouseholds: { [MEMBERSHIP_B]: 'other-household' },
    });
    await expect(
      service.update(HOUSEHOLD_A, ACCOUNT, { ownerMembershipId: MEMBERSHIP_B }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(accountUpdate).not.toHaveBeenCalled();
  });

  it('allows null to mark an account as joint without lookup', async () => {
    const { service, membershipFind, accountUpdate } = makeService({ membershipHouseholds: {} });
    await service.update(HOUSEHOLD_A, ACCOUNT, { ownerMembershipId: null });
    expect(membershipFind).not.toHaveBeenCalled();
    expect(accountUpdate.mock.calls[0]![0].data.ownerMembershipId).toBeNull();
  });
});

describe('AccountsService balances with cross-currency transfers', () => {
  it('ignores counterpart postings in a currency other than the account currency', async () => {
    const dec = (v: string) => ({ toString: () => v });
    const prisma = {
      financialAccount: {
        findMany: vi.fn(() =>
          Promise.resolve([
            { id: 'bb', name: 'BB', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', country: null, institution: null, ownerMembershipId: null, openingBalance: dec('1000.00'), status: 'ACTIVE', sortOrder: 0 },
          ]),
        ),
      },
      posting: {
        groupBy: vi.fn(() =>
          Promise.resolve([
            { accountId: 'bb', currency: 'BRL', _sum: { amount: dec('-600.00') } },
            // Counterpart leg of a BRL→EUR transfer: not money in the BRL account.
            { accountId: 'bb', currency: 'EUR', _sum: { amount: dec('-100.00') } },
          ]),
        ),
      },
    };
    const service = new AccountsService(prisma as unknown as PrismaService);
    const [bb] = await service.listWithBalances('h1');
    expect(Number(bb!.balance)).toBe(400);
  });
});
