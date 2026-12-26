import { describe, expect, it, vi } from 'vitest';
import { ProfileService } from './profile.service';
import type { PrismaService } from '../prisma/prisma.service';

const H = 'household-1';
const ME = 'user-ana';

/** The name a person already has, sent again with the profile form, is not a change (senior review, 02 L3-13). */
function service() {
  const tx = {
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ displayName: 'Ana' })), update: vi.fn(() => Promise.resolve({})) },
    person: { updateMany: vi.fn(() => Promise.resolve({ count: 1 })), findFirst: vi.fn(() => Promise.resolve(null)) },
    householdMembership: { findFirst: vi.fn(() => Promise.resolve({ role: 'OWNER', user: { displayName: 'Ana' } })) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)), upsert: vi.fn(() => Promise.resolve({})) },
    auditEvent: { create: vi.fn((_a: { data: { changedFields: string[] } }) => Promise.resolve({})) },
  };
  const prisma = {
    householdMembership: {
      findFirst: vi.fn(() => Promise.resolve({ role: 'OWNER', person: null, user: { displayName: 'Ana' } })),
    },
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ id: ME, email: 'a@x.test', displayName: 'Ana' })) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)) },
    userAvatar: { findUnique: vi.fn(() => Promise.resolve(null)) },
    person: { findFirst: vi.fn(() => Promise.resolve(null)) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new ProfileService(prisma as unknown as PrismaService), tx };
}

describe('ProfileService.update audit (senior review L3-13)', () => {
  it('does not list displayName as changed when the name stays the same', async () => {
    const { service: svc, tx } = service();
    await svc.update(ME, H, { displayName: 'Ana', preferences: { language: 'pt-PT' } });
    const changed = tx.auditEvent.create.mock.calls[0]![0].data.changedFields;
    expect(changed).not.toContain('displayName');
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
