import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

const HOUSEHOLD_A = '00000000-0000-4000-8000-00000000000a';
const MEMBERSHIP = '00000000-0000-4000-8000-0000000000b1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000c1';

function makeService() {
  const findMany = vi.fn((_args: { where: Record<string, unknown> }) => []);
  const prisma = { transaction: { findMany } };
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
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, { holderPersonId: MEMBERSHIP });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.householdId).toBe(HOUSEHOLD_A);
    expect(where.postings).toEqual({
      some: { account: { holderPersonId: MEMBERSHIP } },
    });
  });

  it('combines owner and account filters in the same posting match', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, { holderPersonId: MEMBERSHIP, accountId: ACCOUNT });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.postings).toEqual({
      some: { accountId: ACCOUNT, account: { holderPersonId: MEMBERSHIP } },
    });
  });

  it('adds no posting filter without filters (all household accounts visible)', async () => {
    const { service, findMany } = makeService();
    await service.list(HOUSEHOLD_A, { role: 'OWNER', personId: null }, {});
    const where = findMany.mock.calls[0]![0].where;
    expect(where.householdId).toBe(HOUSEHOLD_A);
    expect(where.postings).toBeUndefined();
  });
});
