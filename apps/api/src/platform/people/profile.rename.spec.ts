import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProfileService } from './profile.service';
import type { PrismaService } from '../prisma/prisma.service';

const H = 'household-1';
const ME = 'user-ana';

/**
 * Renaming one's own profile must not create a second active person with the same name in the
 * household (senior review L3-01). The check is the same one `people` uses for a new name.
 */
function service(takenBy: { id: string } | null) {
  const personFindFirst = vi.fn(() => Promise.resolve(takenBy));
  const userUpdate = vi.fn(() => Promise.resolve({}));
  const tx = {
    user: {
      findUniqueOrThrow: vi.fn(() => Promise.resolve({ displayName: 'Ana Antiga' })),
      update: userUpdate,
    },
    person: { updateMany: vi.fn(() => Promise.resolve({ count: 1 })), findFirst: personFindFirst },
    householdMembership: { findFirst: vi.fn(() => Promise.resolve({ role: 'OWNER', user: { displayName: 'Ana Antiga' } })) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)), upsert: vi.fn(() => Promise.resolve({})) },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    householdMembership: {
      findFirst: vi.fn(() => Promise.resolve({ role: 'OWNER', person: null, user: { displayName: 'Ana Antiga' } })),
    },
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ id: ME, email: 'a@x.test', displayName: 'Ana Antiga' })) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)) },
    userAvatar: { findUnique: vi.fn(() => Promise.resolve(null)) },
    person: { findFirst: personFindFirst },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new ProfileService(prisma as unknown as PrismaService), userUpdate };
}

describe('ProfileService.update rename (senior review L3-01)', () => {
  it('refuses a name another active person of the household already has, ignoring case', async () => {
    const { service: s, userUpdate } = service({ id: 'other-person' });

    await expect(s.update(ME, H, { displayName: 'ana' })).rejects.toBeInstanceOf(ConflictException);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('accepts a free name', async () => {
    const { service: s, userUpdate } = service(null);

    await s.update(ME, H, { displayName: 'Ana Nova' });

    expect(userUpdate).toHaveBeenCalledOnce();
  });
});
