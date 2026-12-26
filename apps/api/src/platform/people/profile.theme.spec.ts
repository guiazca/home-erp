import { describe, expect, it, vi } from 'vitest';
import { ProfileService } from './profile.service';
import type { PrismaService } from '../prisma/prisma.service';

// The theme the person chose is part of their own preferences: it is saved and returned
// with them, and it never changes who can see or write anything.
const H = 'household-1';
const ME = 'user-ana';

function make(row: { theme: string | null } | null = null) {
  const membership = { role: 'OWNER', person: null, user: { displayName: 'Ana' } };
  const tx = {
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ displayName: 'Ana' })), update: vi.fn(() => Promise.resolve({})) },
    person: { updateMany: vi.fn(() => Promise.resolve({ count: 0 })), findFirst: vi.fn(() => Promise.resolve(null)) },
    householdMembership: { findFirst: vi.fn(() => Promise.resolve(membership)) },
    userPreference: {
      findUnique: vi.fn(() => Promise.resolve(row ? { ...prefsDefaults(), ...row } : null)),
      upsert: vi.fn(() => Promise.resolve({})),
    },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    householdMembership: { findFirst: vi.fn(() => Promise.resolve(membership)) },
    user: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ id: ME, email: 'a@x.test', displayName: 'Ana' })) },
    userPreference: { findUnique: tx.userPreference.findUnique },
    userAvatar: { findUnique: vi.fn(() => Promise.resolve(null)) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new ProfileService(prisma as unknown as PrismaService), tx };
}

function prefsDefaults() {
  return { country: null, language: null, currency: null, timezone: null, startPage: null, hiddenModules: [] };
}

describe('ProfileService theme preference', () => {
  it('saves the chosen theme with the other preferences', async () => {
    const { service, tx } = make();
    await service.update(ME, H, { preferences: { theme: 'dark' } });
    expect(tx.userPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ theme: 'dark' }) }));
  });

  it('clears the theme when null is sent, so the device choice applies again', async () => {
    const { service, tx } = make({ theme: 'dark' });
    await service.update(ME, H, { preferences: { theme: null } });
    expect(tx.userPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ theme: null }) }));
  });

  it('leaves the theme alone when the field is absent', async () => {
    const { service, tx } = make({ theme: 'dark' });
    await service.update(ME, H, { preferences: { timezone: 'Europe/Lisbon' } });
    const calls = tx.userPreference.upsert.mock.calls as unknown as Array<[{ update: Record<string, unknown> }]>;
    expect(calls[0]?.[0].update.theme).toBeUndefined();
  });

  it('returns the saved theme in the preferences', async () => {
    const { service } = make({ theme: 'alto-contraste' });
    const prefs = await service.preferences(ME);
    expect(prefs.theme).toBe('alto-contraste');
  });

  it('reports no theme when the person never chose one', async () => {
    const { service } = make();
    const prefs = await service.preferences(ME);
    expect(prefs.theme).toBeNull();
  });
});
