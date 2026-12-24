import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { InboxService } from './inbox.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const ITEM = '00000000-0000-4000-8000-0000000000e1';
const ACTOR = '00000000-0000-4000-8000-0000000000a1';

/** An item that is already closed: the conditional write finds nothing to change. */
function closedItem() {
  const update = vi.fn(() => Promise.resolve({ id: ITEM }));
  const updateMany = vi.fn(() => Promise.resolve({ count: 0 }));
  const auditCreate = vi.fn(() => Promise.resolve({}));
  const tx = {
    reviewItem: { update, updateMany, findUnique: vi.fn(() => Promise.resolve({ id: ITEM })) },
    auditEvent: { create: auditCreate },
  };
  const prisma = {
    reviewItem: {
      findFirst: vi.fn(() => Promise.resolve({ id: ITEM, status: 'RESOLVED' })),
      update,
      updateMany,
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  const service = new InboxService(prisma as unknown as PrismaService, {} as never);
  return { service, update, updateMany, auditCreate };
}

describe('inbox state changes are conditional (FIN-06)', () => {
  it('does not reopen or rewrite a resolved item when resolving it again', async () => {
    const { service, update } = closedItem();
    await expect(service.resolve(H, ITEM, 'RESOLVED', undefined, ACTOR)).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('does not snooze a resolved or dismissed item back into the open list', async () => {
    const { service, update, updateMany } = closedItem();
    await expect(service.snooze(H, ITEM, new Date('2027-01-10T00:00:00.000Z'), ACTOR)).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { in: ['OPEN', 'SNOOZED'] } }) }),
    );
  });
});
