import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PeopleService } from './people.service';
import type { PrismaService } from '../prisma/prisma.service';

// Unit tests for PeopleService (senior review 02 L3-16). Lookups filter by household, as the database does.
const H = 'household-1';
const OTHER_H = 'household-2';
const ACTOR = 'user-admin';

type Row = {
  id: string;
  householdId: string;
  displayName: string;
  relationship: string | null;
  isActive: boolean;
  membership: { userId: string; role?: string; revokedAt: Date | null } | null;
  count?: [number, number, number];
};

function build(rows: Row[]) {
  const findFirst = vi.fn(({ where }: { where: { id?: { not: string } | string; householdId: string; displayName?: unknown } }) => {
    const found = rows.find((r) => r.householdId === where.householdId && (typeof where.id === 'string' ? r.id === where.id : true));
    // Name lookups: a name clash is an active person with the same name, outside the excepted id.
    if (where.displayName !== undefined) {
      const except = typeof where.id === 'object' ? where.id.not : undefined;
      const clash = rows.find(
        (r) =>
          r.householdId === where.householdId &&
          r.isActive &&
          r.id !== except &&
          r.displayName.toLowerCase() === nameOf(where)?.toLowerCase(),
      );
      return Promise.resolve(clash ? { id: clash.id } : null);
    }
    return Promise.resolve(found ?? null);
  });
  const update = vi.fn(() => Promise.resolve({}));
  const create = vi.fn(() => Promise.resolve({}));
  const auditCreate = vi.fn(() => Promise.resolve({}));
  const tx = { person: { update, create }, auditEvent: { create: auditCreate } };
  const prisma = {
    person: {
      findFirst,
      findMany: vi.fn(() =>
        Promise.resolve(
          rows.map(({ count = [0, 0, 0], ...r }) => ({
            ...r,
            _count: { heldAccounts: count[0], heldContracts: count[1], responsibleContracts: count[2] },
          })),
        ),
      ),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new PeopleService(prisma as unknown as PrismaService), findFirst, update, create, auditCreate };
}

// The name is inside the `equals` clause of the name lookup.
function nameOf(where: { displayName?: unknown }): string | undefined {
  return (where.displayName as { equals?: string } | undefined)?.equals;
}

const ana: Row = { id: 'p-ana', householdId: H, displayName: 'Ana', relationship: null, isActive: true, membership: null };

describe('PeopleService.list', () => {
  it('reports login state, revoked access and the current user', async () => {
    const rows: Row[] = [
      { ...ana, id: 'p-me', displayName: 'Eu', membership: { userId: ACTOR, role: 'OWNER', revokedAt: null }, count: [2, 1, 2] },
      { ...ana, id: 'p-old', displayName: 'Bea', membership: { userId: 'u-bea', role: 'MEMBER', revokedAt: new Date() }, count: [0, 0, 0] },
      { ...ana, id: 'p-none', displayName: 'Cris', count: [0, 0, 0] },
    ];
    const { service } = build(rows);
    const out = await service.list(H, ACTOR);
    const by = Object.fromEntries(out.map((p) => [p.id, p]));
    expect(by['p-me']).toMatchObject({ heldAccounts: 2, contracts: 3 });
    expect(by['p-me']).toMatchObject({ hasLogin: true, accessRevoked: false, isMe: true, role: 'OWNER' });
    expect(by['p-old']).toMatchObject({ hasLogin: false, accessRevoked: true, isMe: false, role: null });
    expect(by['p-none']).toMatchObject({ hasLogin: false, accessRevoked: false, isMe: false, role: null });
  });
});

describe('PeopleService.create', () => {
  it('trims the name, stores an empty relationship as null, and audits in the household', async () => {
    const { service, create, auditCreate } = build([]);
    await service.create(H, { displayName: '  Rui  ', relationship: '  ' }, ACTOR);
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ householdId: H, displayName: 'Rui', relationship: null }) });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ householdId: H, action: 'person.created', entityType: 'Person', actorId: ACTOR }),
    });
  });

  it('refuses a name already used by an active person of the same household, ignoring case', async () => {
    const { service, create } = build([ana]);
    await expect(service.create(H, { displayName: 'ANA' }, ACTOR)).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an empty name', async () => {
    const { service } = build([]);
    await expect(service.create(H, { displayName: '   ' }, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PeopleService.update', () => {
  it('a person of another household is not found and nothing is written', async () => {
    const { service, update } = build([{ ...ana, householdId: OTHER_H }]);
    await expect(service.update(H, 'p-ana', { relationship: 'irmã' }, ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('archiving and reactivating are audited under their own actions', async () => {
    const { service, auditCreate } = build([ana]);
    await service.update(H, 'p-ana', { isActive: false }, ACTOR);
    expect(auditCreate).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ action: 'person.archived', changedFields: ['isActive'] }),
    });

    const inactive = build([{ ...ana, isActive: false }]);
    await inactive.service.update(H, 'p-ana', { isActive: true }, ACTOR);
    expect(inactive.auditCreate).toHaveBeenLastCalledWith({ data: expect.objectContaining({ action: 'person.reactivated' }) });
  });

  it('a plain edit is audited as person.updated', async () => {
    const { service, auditCreate } = build([ana]);
    await service.update(H, 'p-ana', { relationship: 'mãe' }, ACTOR);
    expect(auditCreate).toHaveBeenLastCalledWith({ data: expect.objectContaining({ action: 'person.updated' }) });
  });

  it('renaming to a name held by another active person of the household is refused', async () => {
    const { service, update } = build([ana, { ...ana, id: 'p-bea', displayName: 'Bea' }]);
    await expect(service.update(H, 'p-bea', { displayName: 'ana' }, ACTOR)).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it("the name of someone with a login belongs to that person's profile, not to this user", async () => {
    const withLogin: Row = { ...ana, membership: { userId: 'u-ana', revokedAt: null } };
    const { service, update } = build([withLogin]);
    await expect(service.update(H, 'p-ana', { displayName: 'Outra' }, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('archiving a person whose access is active is refused', async () => {
    const withLogin: Row = { ...ana, membership: { userId: 'u-ana', revokedAt: null } };
    const { service, update } = build([withLogin]);
    await expect(service.update(H, 'p-ana', { isActive: false }, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });
});
