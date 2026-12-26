import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProfileService } from './profile.service';
import type { PrismaService } from '../prisma/prisma.service';

// Unit tests for ProfileService (senior review 02 L3-16). Rename and avatar cases beyond these are in
// profile.rename.spec.ts, profile.audit.spec.ts and avatar.spec.ts.
const H = 'household-1';
const ME = 'user-ana';

function make(role: string | null) {
  const membership = role === null ? null : { role, person: null, user: { displayName: 'Ana' } };
  const tx = {
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ displayName: 'Ana' })), update: vi.fn(() => Promise.resolve({})) },
    person: { updateMany: vi.fn(() => Promise.resolve({ count: 0 })), findFirst: vi.fn(() => Promise.resolve(null)) },
    householdMembership: { findFirst: vi.fn(() => Promise.resolve(membership)) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)), upsert: vi.fn(() => Promise.resolve({})) },
    userAvatar: { deleteMany: vi.fn(() => Promise.resolve({ count: 1 })) },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    householdMembership: { findFirst: vi.fn(() => Promise.resolve(membership)) },
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ id: ME, email: 'a@x.test', displayName: 'Ana' })) },
    userPreference: { findUnique: vi.fn(() => Promise.resolve(null)) },
    userAvatar: { findUnique: vi.fn(() => Promise.resolve(null)) },
    person: { findFirst: tx.person.findFirst },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new ProfileService(prisma as unknown as PrismaService), prisma, tx };
}

describe('ProfileService.get', () => {
  it('a writer sees every start page, and a read-only member only the read ones', async () => {
    const owner = await make('OWNER').service.get(ME, H);
    expect(owner.startPages).toContain('/importar');
    const viewer = await make('VIEWER').service.get(ME, H);
    expect(viewer.startPages).not.toContain('/importar');
    expect(viewer.startPages).toContain('/transacoes');
  });

  it('reports no avatar and no person link when none exists', async () => {
    const out = await make('OWNER').service.get(ME, H);
    expect(out).toMatchObject({ hasAvatar: false, person: null, role: 'OWNER' });
  });
});

describe('ProfileService.update validation', () => {
  it('an empty display name is refused before any write', async () => {
    const { service, tx } = make('OWNER');
    await expect(service.update(ME, H, { displayName: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('a read-only member cannot rename the profile: the name is part of the household records', async () => {
    const { service, tx } = make('VIEWER');
    await expect(service.update(ME, H, { displayName: 'Outra' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('an unknown time zone is refused', async () => {
    const { service } = make('OWNER');
    await expect(service.update(ME, H, { preferences: { timezone: 'Mars/Olympus' } })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a read-only member cannot choose a writer-only start page', async () => {
    const { service } = make('VIEWER');
    await expect(service.update(ME, H, { preferences: { startPage: '/importar' } })).rejects.toMatchObject({
      response: { messageCode: 'PROFILE_START_PAGE_NOT_AVAILABLE' },
    });
  });

  it('country and currency are stored in upper case, and an empty value clears them', async () => {
    const { service, tx } = make('OWNER');
    await service.update(ME, H, { preferences: { country: 'pt', currency: '' } });
    const upsert = tx.userPreference.upsert as unknown as { mock: { calls: Array<[{ update: Record<string, unknown> }]> } };
    expect(upsert.mock.calls[0]?.[0].update).toMatchObject({ country: 'PT', currency: null });
  });
});

describe('ProfileService avatar removal and lookup', () => {
  it('removing the avatar deletes only the caller row and audits the removal', async () => {
    const { service, tx } = make('OWNER');
    await expect(service.clearAvatar(ME, H)).resolves.toEqual({ hasAvatar: false });
    expect(tx.userAvatar.deleteMany).toHaveBeenCalledWith({ where: { userId: ME } });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'profile.avatar_removed', actorId: ME }) });
  });

  it('a missing avatar is a 404 and the lookup is by the caller id only', async () => {
    const { service, prisma } = make('OWNER');
    await expect(service.avatar(ME)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.userAvatar.findUnique).toHaveBeenCalledWith({ where: { userId: ME } });
  });
});
