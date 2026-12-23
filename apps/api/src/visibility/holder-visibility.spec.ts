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

// ADR-0050: visibility is global to the household. No role and no linked person
// hides an account, a card or a movement. Isolation between households is tested
// in the integration suite.

const HOUSEHOLD = 'household-1';
const ME = 'person-me';
const ROLES = [
  { role: 'OWNER', personId: ME },
  { role: 'MEMBER', personId: ME },
  { role: 'MEMBER', personId: null },
  { role: 'VIEWER', personId: null },
] as const;

describe('seesEveryHolder (ADR-0050)', () => {
  it('lets every role see every holder', () => {
    for (const viewer of ROLES) expect(seesEveryHolder(viewer)).toBe(true);
  });
});

describe('visibleAccountsWhere (ADR-0050)', () => {
  it('imposes no restriction on any role', () => {
    for (const viewer of ROLES) expect(visibleAccountsWhere(viewer)).toBeUndefined();
  });
});

describe('hiddenAccountIds (ADR-0050)', () => {
  it('hides nothing and never queries accounts, for any role', async () => {
    for (const viewer of ROLES) {
      const findMany = vi.fn();
      const ids = await hiddenAccountIds({ financialAccount: { findMany } } as never, HOUSEHOLD, viewer);
      expect(ids).toEqual([]);
      expect(findMany).not.toHaveBeenCalled();
    }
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

describe('assertTransactionsVisible (ADR-0050)', () => {
  it('passes for every role and never queries postings or accounts', async () => {
    for (const viewer of ROLES) {
      const prisma = { financialAccount: { findMany: vi.fn() }, posting: { count: vi.fn() } };
      await expect(assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1', null], viewer)).resolves.toBeUndefined();
      expect(prisma.financialAccount.findMany).not.toHaveBeenCalled();
      expect(prisma.posting.count).not.toHaveBeenCalled();
    }
  });

  it('the shared-only view sees movements on every account too', async () => {
    const prisma = { financialAccount: { findMany: vi.fn() }, posting: { count: vi.fn() } };
    await expect(assertTransactionsVisible(prisma as never, HOUSEHOLD, ['tx-1'], SHARED_ONLY_VIEW)).resolves.toBeUndefined();
    expect(prisma.posting.count).not.toHaveBeenCalled();
  });
});

describe('assertAccountIdsVisible (ADR-0050)', () => {
  it('accepts any account for every role, and skips empty references', async () => {
    for (const viewer of ROLES) {
      const prisma = { financialAccount: { findMany: vi.fn() } };
      await expect(assertAccountIdsVisible(prisma as never, HOUSEHOLD, ['acc-other', null], viewer)).resolves.toBeUndefined();
      await expect(assertAccountIdsVisible(prisma as never, HOUSEHOLD, [undefined], viewer)).resolves.toBeUndefined();
      expect(prisma.financialAccount.findMany).not.toHaveBeenCalled();
    }
  });
});
