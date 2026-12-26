import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AccountsService } from './accounts.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { Prisma } from '@prisma/client';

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
    opts.membershipHouseholds[where.id] === where.householdId ? { isActive: true } : null,
  );
  const accountUpdate = vi.fn(({ data }: UpdateArgs) => ({ id: ACCOUNT, ...data }));
  const tx = {
    financialAccount: { findFirst: vi.fn(() => null), update: accountUpdate },
    auditEvent: { create: vi.fn() },
    $queryRaw: vi.fn(),
  };
  const prisma = {
    person: { findFirst: membershipFind },
    financialAccount: { findFirst: vi.fn(() => ({ id: ACCOUNT, holderPersonId: null, currency: 'EUR', openingBalance: '0' })) },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new AccountsService(prisma as unknown as PrismaService), membershipFind, accountUpdate };
}

describe('AccountsService holder', () => {
  it('sets a holder from the same household, filtering by household', async () => {
    const { service, membershipFind, accountUpdate } = makeService({
      membershipHouseholds: { [MEMBERSHIP_B]: HOUSEHOLD_A },
    });
    await service.update(HOUSEHOLD_A, ACCOUNT, { holderPersonId: MEMBERSHIP_B });
    expect(membershipFind.mock.calls[0]![0].where).toEqual({ id: MEMBERSHIP_B, householdId: HOUSEHOLD_A });
    expect(accountUpdate.mock.calls[0]![0].data.holderPersonId).toBe(MEMBERSHIP_B);
  });

  it('rejects a holder from another household (isolation)', async () => {
    const { service, accountUpdate } = makeService({
      membershipHouseholds: { [MEMBERSHIP_B]: 'other-household' },
    });
    await expect(service.update(HOUSEHOLD_A, ACCOUNT, { holderPersonId: MEMBERSHIP_B })).rejects.toBeInstanceOf(NotFoundException);
    expect(accountUpdate).not.toHaveBeenCalled();
  });

  it('allows null to mark an account as shared without lookup', async () => {
    const { service, membershipFind, accountUpdate } = makeService({ membershipHouseholds: {} });
    await service.update(HOUSEHOLD_A, ACCOUNT, { holderPersonId: null });
    expect(membershipFind).not.toHaveBeenCalled();
    expect(accountUpdate.mock.calls[0]![0].data.holderPersonId).toBeNull();
  });
});

describe('AccountsService balances with cross-currency transfers', () => {
  it('ignores counterpart postings in a currency other than the account currency', async () => {
    const dec = (v: string) => ({ toString: () => v });
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
      financialAccount: {
        findMany: vi.fn(() =>
          Promise.resolve([
            {
              id: 'bb',
              name: 'BB',
              kind: 'ASSET',
              type: 'CHECKING',
              currency: 'BRL',
              country: null,
              institution: null,
              holderPersonId: null,
              openingBalance: dec('1000.00'),
              openingBalanceDate: new Date('2020-01-01T00:00:00.000Z'),
              status: 'ACTIVE',
              sortOrder: 0,
            },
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
    const [bb] = await service.listWithBalances('h1', { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(bb!.balance).toFixed(2)).toBe('400.00');
  });
});

describe('AccountsService archive / reactivate', () => {
  const H = '00000000-0000-4000-8000-00000000000a';
  const ID = '00000000-0000-4000-8000-0000000000c1';

  function make(account: { status: string; type: string } | null) {
    const tx = {
      financialAccount: { updateMany: vi.fn((_a: { data: unknown }) => ({ count: 1 })), update: vi.fn() },
      auditEvent: { create: vi.fn() },
    };
    const prisma = {
      financialAccount: {
        findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
          account && where.householdId === H ? { id: ID, ...account } : null,
        ),
      },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    };
    return { service: new AccountsService(prisma as unknown as PrismaService), tx };
  }

  it('archives an active account without touching balances or postings', async () => {
    const { service, tx } = make({ status: 'ACTIVE', type: 'CHECKING' });
    await expect(service.archive(H, ID)).resolves.toEqual({ id: ID, status: 'ARCHIVED' });
    expect(tx.financialAccount.updateMany.mock.calls[0]![0].data).toEqual({ status: 'ARCHIVED' });
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('account.archived');
  });

  it('reactivates an archived account', async () => {
    const { service } = make({ status: 'ARCHIVED', type: 'CHECKING' });
    await expect(service.reactivate(H, ID)).resolves.toEqual({ id: ID, status: 'ACTIVE' });
  });

  it('refuses invalid transitions', async () => {
    await expect(make({ status: 'ARCHIVED', type: 'CHECKING' }).service.archive(H, ID)).rejects.toThrow();
    await expect(make({ status: 'ACTIVE', type: 'CHECKING' }).service.reactivate(H, ID)).rejects.toThrow();
    await expect(make({ status: 'CLOSED', type: 'CHECKING' }).service.reactivate(H, ID)).rejects.toThrow();
  });

  it('sends card accounts through the card module', async () => {
    const { service, tx } = make({ status: 'ACTIVE', type: 'CREDIT_CARD' });
    await expect(service.archive(H, ID)).rejects.toThrow();
    await expect(service.update(H, ID, { name: 'x' })).rejects.toThrow();
    expect(tx.financialAccount.updateMany).not.toHaveBeenCalled();
  });

  it("cannot archive another household's account (isolation)", async () => {
    const { service, tx } = make({ status: 'ACTIVE', type: 'CHECKING' });
    await expect(service.archive('other-household', ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.financialAccount.updateMany).not.toHaveBeenCalled();
  });
});

describe('AccountsService opening balance and institution', () => {
  function make(movements: number, institutionExists: boolean) {
    const accountUpdate = vi.fn(({ data }: UpdateArgs) => ({ id: ACCOUNT, ...data }));
    const institutionCreate = vi.fn();
    const institutionFind = vi.fn(() => (institutionExists ? { id: 'inst-1' } : null));
    const tx = {
      financialAccount: { findFirst: vi.fn(() => null), update: accountUpdate },
      institution: { findFirst: institutionFind, create: institutionCreate },
      auditEvent: { create: vi.fn() },
      // The row lock and the count happen inside the transaction.
      $queryRaw: vi.fn(),
      posting: { count: vi.fn(() => movements) },
    };
    const prisma = {
      financialAccount: {
        findFirst: vi.fn(() => ({ id: ACCOUNT, type: 'CHECKING', country: 'PT', currency: 'EUR', openingBalance: '0' })),
      },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    };
    return { service: new AccountsService(prisma as unknown as PrismaService), accountUpdate, institutionCreate };
  }

  it('changes the opening balance while the account has no movements', async () => {
    const { service, accountUpdate } = make(0, false);
    await service.update(HOUSEHOLD_A, ACCOUNT, { openingBalance: '250.00' });
    expect(String(accountUpdate.mock.calls[0]![0].data.openingBalance)).toBe('250');
  });

  it('refuses to change the opening balance once there are movements', async () => {
    const { service, accountUpdate } = make(3, false);
    await expect(service.update(HOUSEHOLD_A, ACCOUNT, { openingBalance: '250.00' })).rejects.toMatchObject({
      response: { messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED' },
    });
    expect(accountUpdate).not.toHaveBeenCalled();
  });

  it('reuses an existing institution by name and creates a missing one', async () => {
    const reuse = make(0, true);
    await reuse.service.update(HOUSEHOLD_A, ACCOUNT, { institutionName: 'Banco Ficticio' });
    expect(reuse.institutionCreate).not.toHaveBeenCalled();
    expect(reuse.accountUpdate.mock.calls[0]![0].data.institutionId).toBe('inst-1');

    const fresh = make(0, false);
    await fresh.service.update(HOUSEHOLD_A, ACCOUNT, { institutionName: 'Banco Novo' });
    expect(fresh.institutionCreate).toHaveBeenCalledTimes(1);
  });

  it('removes the institution when the name is null', async () => {
    const { service, accountUpdate } = make(0, false);
    await service.update(HOUSEHOLD_A, ACCOUNT, { institutionName: null });
    expect(accountUpdate.mock.calls[0]![0].data.institutionId).toBeNull();
  });
});

describe('AccountsService current versus projected balance (FIN-017)', () => {
  it('leaves movements dated after today out of the current balance', async () => {
    const dec = (v: string) => ({ toString: () => v });
    const groupBy = vi.fn(({ where }: { where: { transaction?: { date?: { lte?: Date } } } }) => {
      if (!('transaction' in where) || !where.transaction?.date)
        return Promise.resolve([{ accountId: 'cgd', currency: 'EUR', _sum: { amount: dec('-100.00') } }]);
      return Promise.resolve([{ accountId: 'cgd', currency: 'EUR', _sum: { amount: dec('-600.00') } }]);
    });
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
      financialAccount: {
        findMany: vi.fn(() =>
          Promise.resolve([
            {
              id: 'cgd',
              name: 'CGD',
              kind: 'ASSET',
              type: 'CHECKING',
              currency: 'EUR',
              country: null,
              institution: null,
              holderPersonId: null,
              openingBalance: dec('1000.00'),
              openingBalanceDate: new Date('2020-01-01T00:00:00.000Z'),
              status: 'ACTIVE',
              sortOrder: 0,
            },
          ]),
        ),
      },
      posting: { groupBy },
    };
    const [account] = await new AccountsService(prisma as unknown as PrismaService).listWithBalances('h', {
      role: 'OWNER',
      personId: null,
    });
    expect(account!.balance).toBe('900.000000');
    expect(account!.currentBalance).toBe('400.000000');
  });
});

describe('AccountsService create name', () => {
  it.each(['', '   ', '\t \n'])('refuses the blank name %j before writing anything', async (name) => {
    const prisma = {
      financialAccount: { aggregate: vi.fn() },
      $transaction: vi.fn(),
    };
    const service = new AccountsService(prisma as unknown as PrismaService);

    const error = await service.create(HOUSEHOLD_A, { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toEqual({ messageCode: 'ACCOUNT_NAME_EMPTY' });
    expect(prisma.financialAccount.aggregate).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('AccountsService create kind and type (financial audit, FIN-024)', () => {
  it.each([
    ['LIABILITY', 'CHECKING'],
    ['LIABILITY', 'SAVINGS'],
    ['LIABILITY', 'MEAL_BENEFIT'],
    ['ASSET', 'LOAN'],
    ['ASSET', 'MORTGAGE'],
  ] as const)('refuses a %s account of type %s before writing anything', async (kind, type) => {
    const prisma = { financialAccount: { aggregate: vi.fn() }, $transaction: vi.fn() };
    const service = new AccountsService(prisma as unknown as PrismaService);

    const error = await service.create(HOUSEHOLD_A, { name: 'X', kind, type, currency: 'EUR' }).catch((e: unknown) => e);

    expect((error as BadRequestException).getResponse()).toEqual({ messageCode: 'ACCOUNT_KIND_TYPE_MISMATCH' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['ASSET', 'CHECKING'],
    ['ASSET', 'MEAL_BENEFIT'],
    ['ASSET', 'OTHER'],
    ['LIABILITY', 'LOAN'],
    ['LIABILITY', 'MORTGAGE'],
    ['LIABILITY', 'OTHER'],
  ] as const)('accepts a %s account of type %s', async (kind, type) => {
    const prisma = {
      financialAccount: { aggregate: vi.fn(() => Promise.resolve({ _max: { sortOrder: 0 } })) },
      $transaction: vi.fn(() => Promise.resolve({ id: 'a' })),
    };
    const service = new AccountsService(prisma as unknown as PrismaService);

    await service.create(HOUSEHOLD_A, { name: 'X', kind, type, currency: 'EUR' });

    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
});
