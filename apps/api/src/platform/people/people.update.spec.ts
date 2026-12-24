import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PeopleService } from './people.service';
import type { PrismaService } from '../prisma/prisma.service';

const H = 'household-1';
const ACTOR = 'user-admin';

/** One person, optionally linked to a membership (userId, revokedAt). */
function service(person: {
  displayName: string;
  isActive: boolean;
  membership: { userId: string; revokedAt: Date | null } | null;
}) {
  const update = vi.fn(() => Promise.resolve({}));
  const tx = {
    person: { update, create: vi.fn() },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    person: {
      findFirst: vi.fn(() => Promise.resolve({ id: 'p1', ...person })),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new PeopleService(prisma as unknown as PrismaService), update };
}

describe('PeopleService.update: a person whose access was withdrawn (senior review L3-02)', () => {
  it('can be archived when the membership is revoked: the revoked link is not access', async () => {
    const { service: s, update } = service({
      displayName: 'Ana',
      isActive: true,
      membership: { userId: 'user-ana', revokedAt: new Date('2026-12-01T00:00:00Z') },
    });

    await s.update(H, 'p1', { isActive: false } as never, ACTOR);

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ isActive: false }) }));
  });

  it('still refuses to archive a person whose access is active', async () => {
    const { service: s, update } = service({
      displayName: 'Ana',
      isActive: true,
      membership: { userId: 'user-ana', revokedAt: null },
    });

    await expect(s.update(H, 'p1', { isActive: false } as never, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });
});
