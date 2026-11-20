import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';

/**
 * Regression: TransactionsService.list filters by `account.ownerMembershipId`.
 * With a Prisma client generated before migration 20261105090000_account_owner,
 * tsc fails on that filter and the query throws "Unknown argument" at runtime.
 * If this fails, run `pnpm db:generate`.
 */
describe('generated Prisma client', () => {
  it('knows FinancialAccount.ownerMembershipId', () => {
    expect(Object.keys(Prisma.FinancialAccountScalarFieldEnum)).toContain('ownerMembershipId');
  });
});
