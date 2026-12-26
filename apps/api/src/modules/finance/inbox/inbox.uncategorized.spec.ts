import { describe, expect, it, vi } from 'vitest';
import { InboxService } from './inbox.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const TX = '00000000-0000-4000-8000-0000000000f1';

/** One uncategorized expense; `existing` is a review item for it that the dedupe may find. */
function build(
  existing: { status: string } | null,
  openItems: Array<{ id: string; subjectId: string }> = [],
  stillUncategorized: string[] = [],
) {
  const created = vi.fn(() => Promise.resolve({}));
  const updateMany = vi.fn(() => Promise.resolve({ count: 1 }));
  // A dedupe lookup honours its status filter: an item in a closed state matches only when the filter allows it.
  const findFirst = vi.fn(({ where }: { where: { status?: unknown } }) => {
    if (!existing) return Promise.resolve(null);
    if (where.status === undefined) return Promise.resolve({ id: 'old' });
    return Promise.resolve(JSON.stringify(where.status).includes(existing.status) ? { id: 'old' } : null);
  });
  const db = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    reviewItem: { findFirst, create: created, updateMany },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    transaction: {
      findMany: vi.fn(({ where, cursor }: { where: { id?: unknown }; cursor?: unknown }) => {
        if (where.id !== undefined) return Promise.resolve(stillUncategorized.map((id) => ({ id })));
        // One page only: the cursor loop must end after it.
        if (cursor !== undefined) return Promise.resolve([]);
        return Promise.resolve([{ id: TX, description: 'Padaria', date: new Date('2026-12-01') }]);
      }),
    },
    reviewItem: {
      findMany: vi.fn(({ where }: { where: { subjectId?: unknown } }) => Promise.resolve(where.subjectId === undefined ? openItems : [])),
      updateMany,
    },
    $transaction: (fn: (t: typeof db) => Promise<unknown>) => Promise.resolve(fn(db)),
  };
  const recurring = { detectMissingCharges: vi.fn(() => Promise.resolve(0)) };
  const service = new InboxService(prisma as unknown as PrismaService, recurring as never);
  return { service, created, updateMany };
}

describe('uncategorized alerts (senior review, 01b FIN-39)', () => {
  it('does not flag a movement again after its alert was dismissed', async () => {
    const { service, created } = build({ status: 'DISMISSED' });
    await service.runChecks(H);
    expect(created).not.toHaveBeenCalled();
  });

  it('closes the open alert of a movement that has been categorised or cancelled', async () => {
    const { service, updateMany } = build(null, [{ id: 'item-1', subjectId: TX }], []);
    await service.runChecks(H);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'item-1', status: { in: ['OPEN', 'SNOOZED'] } }),
        data: expect.objectContaining({ status: 'RESOLVED' }),
      }),
    );
  });

  it('keeps the alert of a movement that is still uncategorised', async () => {
    const { service, updateMany } = build(null, [{ id: 'item-1', subjectId: TX }], [TX]);
    await service.runChecks(H);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
