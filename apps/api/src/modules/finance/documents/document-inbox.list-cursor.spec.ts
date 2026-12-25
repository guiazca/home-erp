import { describe, expect, it, vi } from 'vitest';
import { DocumentInboxService } from './document-inbox.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { TransactionsService } from '../transactions/transactions.service';

// Regression for senior review 01b FIN-49: "load more" returned an empty page when the cursor item
// had been reviewed meanwhile, because the cursor was looked up among the PENDING items only.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const CURSOR = '00000000-0000-4000-8000-0000000000c1';
const CREATED = new Date('2026-12-01T10:00:00.000Z');

function build(cursorRow: { id: string; createdAt: Date } | null) {
  const findFirst = vi.fn((_args: unknown) => Promise.resolve(cursorRow));
  const findMany = vi.fn((_args: unknown) => Promise.resolve([]));
  const prisma = { documentInboxItem: { findFirst, findMany } };
  const service = new DocumentInboxService(prisma as unknown as PrismaService, {} as unknown as TransactionsService);
  return { service, findFirst, findMany };
}

describe('DocumentInboxService.list cursor (senior review 01b FIN-49)', () => {
  it('pages on by key after the cursor item was reviewed, instead of by a cursor among PENDING items', async () => {
    const { service, findFirst, findMany } = build({ id: CURSOR, createdAt: CREATED });

    await service.list(HOUSEHOLD, { cursor: CURSOR, limit: 50 });

    // The cursor row is looked up in the household alone, whatever its status is now.
    const lookup = findFirst.mock.calls[0]![0] as { where: Record<string, unknown> };
    expect(lookup.where).toEqual({ id: CURSOR, householdId: HOUSEHOLD });

    // The page is the pending rows that sort after the cursor key, with no Prisma cursor option
    // (which would need the cursor row to be in the filtered set).
    const page = findMany.mock.calls[0]![0] as Record<string, unknown>;
    expect(page).not.toHaveProperty('cursor');
    expect(page).toMatchObject({
      where: {
        householdId: HOUSEHOLD,
        status: 'PENDING',
        OR: [{ createdAt: { lt: CREATED } }, { createdAt: CREATED, id: { lt: CURSOR } }],
      },
      take: 51,
    });
  });

  it('returns an empty page for a cursor that is not in the household', async () => {
    const { service, findMany } = build(null);

    const result = await service.list(HOUSEHOLD, { cursor: CURSOR, limit: 50 });

    expect(result).toEqual({ items: [], nextCursor: null });
    expect(findMany).not.toHaveBeenCalled();
  });
});
