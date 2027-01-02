/** Alertas da plataforma (segurança, aparelho novo, tarefa que desistiu) contra PostgreSQL real. Dados sintéticos. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlatformAlertSource } from '../../../src/platform/alerts/platform-alert-source';
import { newId } from '../../../src/shared/id';
import { connect, makeHousehold } from '../helpers';

const { prisma } = connect();
const now = new Date();
let H: Awaited<ReturnType<typeof makeHousehold>>;
let userId = '';
const userIds: string[] = [];

const collect = () => new PlatformAlertSource(prisma).collect({ householdId: H.householdId, today: now, now });

beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'ALR-PLAT');
  userId = newId();
  userIds.push(userId);
  await prisma.user.create({ data: { id: userId, email: `alr-plat-${userId}@example.test`, passwordHash: 'x', displayName: 'Sintetico' } });
  await prisma.householdMembership.create({ data: { id: newId(), householdId: H.householdId, userId, role: 'OWNER' } });
  const ua = 'UA sintetico 1';
  // Old session, so the device is known.
  await prisma.session.create({
    data: {
      id: newId(),
      userId,
      tokenHash: `h-${newId()}`,
      userAgent: ua,
      createdAt: new Date(now.getTime() - 30 * 86_400_000),
      expiresAt: new Date(now.getTime() + 86_400_000),
    },
  });
  // New device, today.
  await prisma.session.create({
    data: { id: newId(), userId, tokenHash: `h-${newId()}`, userAgent: 'UA sintetico 2', expiresAt: new Date(now.getTime() + 86_400_000) },
  });
  await prisma.auditEvent.create({
    data: {
      id: newId(),
      householdId: H.householdId,
      actorType: 'HUMAN',
      actorId: userId,
      action: 'password.changed',
      entityType: 'User',
      entityId: userId,
    },
  });
  await prisma.backgroundJob.create({
    data: { id: newId(), householdId: H.householdId, kind: 'sintetico.tarefa', payload: {}, status: 'dead', runAfter: now, attempts: 5 },
  });
}, 60_000);

afterAll(async () => {
  await prisma.backgroundJob.deleteMany({ where: { householdId: H.householdId } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.householdMembership.deleteMany({ where: { householdId: H.householdId } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

describe('alertas da plataforma', () => {
  it('mostra a senha trocada, o aparelho novo e a tarefa que desistiu', async () => {
    const drafts = await collect();
    const kinds = drafts.map((d) => d.kind).sort();
    expect(kinds).toEqual(['JOB_GAVE_UP', 'NEW_DEVICE', 'SECURITY_PASSWORD'].sort());
    expect(drafts.find((d) => d.kind === 'SECURITY_PASSWORD')?.userId).toBe(userId);
    expect(drafts.find((d) => d.kind === 'NEW_DEVICE')?.userId).toBe(userId);
    expect(drafts.find((d) => d.kind === 'JOB_GAVE_UP')?.params).toEqual({ name: 'sintetico.tarefa' });
    expect(JSON.stringify(drafts)).not.toContain('UA sintetico');
  });
});
