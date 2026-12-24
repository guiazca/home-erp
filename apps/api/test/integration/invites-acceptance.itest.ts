/** Invitations (issue #7): single use, expiry, and creation only by the instance administrator. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const instance = new InstanceService(prisma);
const invites = new InvitesService(prisma, instance, new CredentialThrottle());

const label = (name: string) => `${name}-${newId().slice(-12)}@exemplo.local`;

async function user(name: string) {
  const id = newId();
  const address = label(name);
  await prisma.user.create({ data: { id, email: address, passwordHash: 'dummy-hash-nao-usado', displayName: name } });
  return { userId: id, email: address };
}

let admin: { userId: string; householdId: string; email: string };
let member: { userId: string; householdId: string };

beforeAll(async () => {
  await prisma.$connect();
  // Shared disposable database: the administrator is set for this file and cleared afterwards.
  await instance.settings();
  const adminUser = await user('admin-convites');
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: adminUser.userId } });
  const adminHome = await makeHousehold(prisma, 'Convites admin');
  admin = { ...adminUser, householdId: adminHome.householdId };
  const memberUser = await user('membro-convites');
  const memberHome = await makeHousehold(prisma, 'Convites membro');
  member = { userId: memberUser.userId, householdId: memberHome.householdId };
});

afterAll(async () => {
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: null } });
  await prisma.$disconnect();
});

describe('invitations are single use, expire, and are created by the instance administrator', () => {
  it('accepts an invitation once: a second acceptance, even a concurrent one, is refused', async () => {
    const invite = await invites.create({ userId: admin.userId, householdId: admin.householdId }, { role: 'VIEWER' });
    const first = await user('primeiro');
    const second = await user('segundo');

    const outcomes = await Promise.allSettled([
      prisma.$transaction((tx) => invites.claim(tx, invite.token, first.email, first.userId)),
      prisma.$transaction((tx) => invites.claim(tx, invite.token, second.email, second.userId)),
    ]);

    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === 'rejected')).toHaveLength(1);
    const stored = await prisma.householdInvite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(stored.acceptedAt).not.toBeNull();
    // Nobody is accepted twice: the record names exactly one accepting user.
    expect([first.userId, second.userId]).toContain(stored.acceptedById);
    const late = await user('tardio');
    await expect(prisma.$transaction((tx) => invites.claim(tx, invite.token, late.email, late.userId))).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVITE_INVALID' },
    });
  });

  it('refuses an expired invitation, and says nothing about why', async () => {
    const invite = await invites.create({ userId: admin.userId, householdId: admin.householdId }, { role: 'VIEWER', expiresInDays: 1 });
    await prisma.householdInvite.update({ where: { id: invite.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const taker = await user('expirado');

    await expect(prisma.$transaction((tx) => invites.claim(tx, invite.token, taker.email, taker.userId))).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVITE_INVALID' },
    });
    const stored = await prisma.householdInvite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(stored.acceptedAt).toBeNull();
  });

  it('refuses to create an invitation for someone who is not the instance administrator', async () => {
    await expect(invites.create({ userId: member.userId, householdId: member.householdId }, { role: 'VIEWER' })).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVITES_ADMIN_ONLY' },
    });
    expect(await prisma.householdInvite.count({ where: { createdById: member.userId } })).toBe(0);
  });

  it('refuses a validity beyond the maximum, so an invitation cannot be made to last indefinitely', async () => {
    await expect(
      invites.create({ userId: admin.userId, householdId: admin.householdId }, { role: 'VIEWER', expiresInDays: 10_000 }),
    ).rejects.toMatchObject({ response: { messageCode: 'AUTH_INVITE_VALIDITY_RANGE' } });
  });
});
