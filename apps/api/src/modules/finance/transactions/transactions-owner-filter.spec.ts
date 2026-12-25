import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

const HOUSEHOLD_A = '00000000-0000-4000-8000-00000000000a';
const HOLDER_PERSON = '00000000-0000-4000-8000-0000000000b1'; // the person whose accounts are filtered
const VIEWER_PERSON = '00000000-0000-4000-8000-0000000000b2'; // the member asking
const ACCOUNT = '00000000-0000-4000-8000-0000000000c1';
const HOLDER_ACCOUNT = '00000000-0000-4000-8000-0000000000c2';

// financialAccount.findMany returns the accounts the viewer cannot see: those held by someone else.
function makeService() {
  const findMany = vi.fn((_args: { where: Record<string, unknown> }) => []);
  const financialAccount = { findMany: vi.fn(() => Promise.resolve([{ id: HOLDER_ACCOUNT }])) };
  const prisma = { transaction: { findMany }, financialAccount };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    {} as LedgerService,
    {} as CardsService,
    {} as RefundsService,
  );
  return { service, findMany };
}

describe('TransactionsService.list owner filter', () => {
  it('filters postings by account owner and always scopes by household', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, { holderPersonId: HOLDER_PERSON });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.householdId).toBe(HOUSEHOLD_A);
    expect(where.postings).toEqual({
      some: { account: { holderPersonId: HOLDER_PERSON } },
    });
  });

  it('combines owner and account filters in the same posting match', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, { holderPersonId: HOLDER_PERSON, accountId: ACCOUNT });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.postings).toEqual({
      some: { accountId: ACCOUNT, account: { holderPersonId: HOLDER_PERSON } },
    });
  });

  it('adds no posting filter without filters (all household accounts visible)', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, {});
    const where = findMany.mock.calls[0]![0].where;
    expect(where.householdId).toBe(HOUSEHOLD_A);
    expect(where.postings).toBeUndefined();
  });

  it('a member sees the holder filter as a view only: ADR-0050 gives every member every account (senior review 02 L1-04)', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'MEMBER', personId: VIEWER_PERSON }, { holderPersonId: HOLDER_PERSON });
    const where = findMany.mock.calls[0]![0].where as { AND: unknown[]; postings: unknown };
    // No hidden-account exclusion applies, so the holder filter is the only posting restriction.
    expect(where.AND).toEqual([{}]);
    expect(where.postings).toEqual({ some: { account: { holderPersonId: HOLDER_PERSON } } });
  });
});
