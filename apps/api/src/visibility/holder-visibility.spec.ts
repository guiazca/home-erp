import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  SHARED_ONLY_VIEW,
  assertAccountIdsVisible,
  assertTransactionsVisible,
  hiddenAccountIds,
  noHiddenPostings,
  seesEveryHolder,
  visibleAccountsWhere,
  visibleByAccountField,
  visibleCardsWhere,
} from './holder-visibility';

const HOUSEHOLD = 'household-1';
const ME = 'person-me';

describe('seesEveryHolder', () => {
  it('lets only the OWNER see every holder', () => {
    expect(seesEveryHolder({ role: 'OWNER', personId: ME })).toBe(true);
    expect(seesEveryHolder({ role: 'MEMBER', personId: ME })).toBe(false);
    expect(seesEveryHolder({ role: 'VIEWER', personId: null })).toBe(false);
  });
});

describe('visibleAccountsWhere', () => {
  it('imposes no restriction on the OWNER', () => {
    expect(visibleAccountsWhere({ role: 'OWNER', personId: ME })).toBeUndefined();
  });

  it('shows shared accounts and the viewer’s own, never another holder’s', () => {
    expect(visibleAccountsWhere({ role: 'MEMBER', personId: ME })).toEqual({
      OR: [{ holderPersonId: null }, { holderPersonId: ME }],
    });
  });

  it('shows only shared accounts to a member without a linked person', () => {
    expect(visibleAccountsWhere({ role: 'MEMBER', personId: null })).toEqual({
      OR: [{ holderPersonId: null }],
    });
  });
});

describe('hiddenAccountIds', () => {
  it('returns nothing for the OWNER without querying', async () => {
    const findMany = vi.fn();
    const ids = await hiddenAccountIds({ financialAccount: { findMany } } as never, HOUSEHOLD, { role: 'OWNER', personId: ME });
    expect(ids).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('queries accounts of other holders inside the household only', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: 'acc-other' }]);
    const ids = await hiddenAccountIds({ financialAccount: { findMany } } as never, HOUSEHOLD, { role: 'MEMBER', personId: ME });
    expect(ids).toEqual(['acc-other']);
    expect(findMany).toHaveBeenCalledWith({
      where: { householdId: HOUSEHOLD, holderPersonId: { notIn: [ME] } },
      select: { id: true },
    });
  });

  it('hides every held account from a member without a person', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    await hiddenAccountIds({ financialAccount: { findMany } } as never, HOUSEHOLD, { role: 'MEMBER', personId: null });
    expect(findMany).toHaveBeenCalledWith({
      where: { householdId: HOUSEHOLD, holderPersonId: { not: null } },
      select: { id: true },
    });
  });
});

describe('noHiddenPostings and visibleCardsWhere', () => {
  it('adds no clause when nothing is hidden', () => {
    expect(noHiddenPostings([])).toEqual({});
    expect(visibleCardsWhere([])).toEqual({});
  });

  it('excludes transactions that post to a hidden account', () => {
    expect(noHiddenPostings(['acc-other'])).toEqual({ postings: { none: { accountId: { in: ['acc-other'] } } } });
  });

  it('excludes cards whose account is hidden (a card inherits its account)', () => {
    expect(visibleCardsWhere(['acc-other'])).toEqual({ accountId: { notIn: ['acc-other'] } });
  });
});

describe('visibleByAccountField', () => {
  it('keeps records without an account and drops those on hidden accounts', () => {
    expect(visibleByAccountField([])).toEqual({});
    expect(visibleByAccountField(['acc-other'])).toEqual({
      OR: [{ accountId: null }, { accountId: { notIn: ['acc-other'] } }],
    });
  });
});

describe('assertTransactionsVisible', () => {
  it('refuses with 404 when a movement touches a hidden account, without revealing it', async () => {
    const prisma = {
      financialAccount: { findMany: vi.fn().mockResolvedValue([{ id: 'acc-other' }]) },
      posting: { count: vi.fn().mockResolvedValue(1) },
    };
    const error = await assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1', null], { role: 'MEMBER', personId: ME }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(NotFoundException);
    expect(error).toMatchObject({ response: { messageCode: 'VISIBILITY_MOVEMENT_NOT_FOUND' } });
    expect(prisma.posting.count).toHaveBeenCalledWith({
      where: { transactionId: { in: ['tx-1'] }, transaction: { householdId: HOUSEHOLD }, accountId: { in: ['acc-other'] } },
    });
  });

  it('passes when no movement touches a hidden account', async () => {
    const prisma = {
      financialAccount: { findMany: vi.fn().mockResolvedValue([{ id: 'acc-other' }]) },
      posting: { count: vi.fn().mockResolvedValue(0) },
    };
    await expect(
      assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1'], { role: 'MEMBER', personId: ME }),
    ).resolves.toBeUndefined();
  });

  it('does nothing without ids or for the OWNER, and never queries postings', async () => {
    const prisma = { financialAccount: { findMany: vi.fn() }, posting: { count: vi.fn() } };
    await assertTransactionsVisible(prisma as never, HOUSEHOLD, [null, undefined], { role: 'MEMBER', personId: ME });
    await assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1'], { role: 'OWNER', personId: ME });
    expect(prisma.financialAccount.findMany).not.toHaveBeenCalled();
    expect(prisma.posting.count).not.toHaveBeenCalled();
  });

  it('the shared-only view cannot see any held account', async () => {
    const prisma = {
      financialAccount: { findMany: vi.fn().mockResolvedValue([{ id: 'acc-held' }]) },
      posting: { count: vi.fn().mockResolvedValue(1) },
    };
    await expect(assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1'], SHARED_ONLY_VIEW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('assertAccountIdsVisible', () => {
  it('refuses with 404 when a referenced account is hidden', async () => {
    const prisma = { financialAccount: { findMany: vi.fn().mockResolvedValue([{ id: 'acc-other' }]) } };
    const error = await assertAccountIdsVisible(prisma as never, HOUSEHOLD, ['acc-other'], { role: 'MEMBER', personId: ME }).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ response: { messageCode: 'VISIBILITY_ACCOUNT_NOT_FOUND' } });
  });

  it('accepts shared accounts and skips empty references', async () => {
    const prisma = { financialAccount: { findMany: vi.fn().mockResolvedValue([{ id: 'acc-other' }]) } };
    await expect(
      assertAccountIdsVisible(prisma as never, HOUSEHOLD, ['acc-shared', null], { role: 'MEMBER', personId: ME }),
    ).resolves.toBeUndefined();
    await expect(
      assertAccountIdsVisible(prisma as never, HOUSEHOLD, [undefined], { role: 'MEMBER', personId: ME }),
    ).resolves.toBeUndefined();
    expect(prisma.financialAccount.findMany).toHaveBeenCalledTimes(1);
  });
});
