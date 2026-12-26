import { describe, expect, it, vi } from 'vitest';
import { refundsByCategory } from './refund-reads';
import type { Prisma } from '@prisma/client';

// Regression for senior review 01b FIN-110: with a category scope the query read every link of the period
// and dropped the other categories in memory. The category is now part of the query.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';

describe('refundsByCategory category scope (senior review 01b FIN-110)', () => {
  it('filters the links by the category in the database query', async () => {
    const findMany = vi.fn((_args: unknown) => Promise.resolve([]));
    const db = { refundLink: { findMany } } as unknown as Prisma.TransactionClient;

    await refundsByCategory(db, HOUSEHOLD, new Date('2026-11-01'), new Date('2026-11-30'), [], { categoryId: 'cat-food' });

    const args = findMany.mock.calls[0]?.[0] as { where: { householdId: string; expense: Record<string, unknown> } };
    expect(args.where.householdId).toBe(HOUSEHOLD);
    expect(args.where.expense.AND).toEqual([{ postings: { some: { categoryId: 'cat-food' } } }]);
  });

  it('does not add a category filter without a category scope', async () => {
    const findMany = vi.fn((_args: unknown) => Promise.resolve([]));
    const db = { refundLink: { findMany } } as unknown as Prisma.TransactionClient;

    await refundsByCategory(db, HOUSEHOLD, new Date('2026-11-01'), new Date('2026-11-30'), []);

    const args = findMany.mock.calls[0]?.[0] as { where: { expense: Record<string, unknown> } };
    expect(args.where.expense.AND).toBeUndefined();
  });
});
