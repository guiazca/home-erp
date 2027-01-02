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
let phoneSessionId = '';
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

const collect = () => new PlatformAlertSource(prisma).collect({ householdId: H.householdId, today: now, now });

beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'ALR-PLAT');
  userId = newId();
  userIds.push(userId);
  await prisma.user.create({ data: { id: userId, email: `alr-plat-${userId}@example.test`, passwordHash: 'x', displayName: 'Sintetico' } });
  await prisma.householdMembership.create({ data: { id: newId(), householdId: H.householdId, userId, role: 'OWNER' } });
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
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
  // New device, today: another browser on another system.
  phoneSessionId = newId();
  await prisma.session.create({
    data: { id: phoneSessionId, userId, tokenHash: `h-${newId()}`, userAgent: PHONE, expiresAt: new Date(now.getTime() + 86_400_000) },
  });
  // The same computer after a browser update: not a new device.
  await prisma.session.create({
    data: {
      id: newId(),
      userId,
      tokenHash: `h-${newId()}`,
      userAgent: ua.replace('140', '141'),
      expiresAt: new Date(now.getTime() + 86_400_000),
    },
  });
  // A credential for an AI, issued by the command on the server: a session of its own, and an event without an actor.
  const tokenId = newId();
  await prisma.session.create({
    data: {
      id: tokenId,
      userId,
      tokenHash: `h-${newId()}`,
      userAgent: 'api-token-cli',
      apiReadOnly: true,
      apiHouseholdId: H.householdId,
      expiresAt: new Date(now.getTime() + 86_400_000),
    },
  });
  await prisma.auditEvent.create({
    data: {
      id: newId(),
      householdId: H.householdId,
      actorType: 'SYSTEM',
      action: 'api_token.issued',
      entityType: 'Session',
      entityId: tokenId,
    },
  });
  // Somebody who has just joined: the only device of the account is not a new one.
  const joinedId = newId();
  userIds.push(joinedId);
  await prisma.user.create({
    data: { id: joinedId, email: `alr-plat-${joinedId}@example.test`, passwordHash: 'x', displayName: 'Sintetico novo' },
  });
  await prisma.householdMembership.create({ data: { id: newId(), householdId: H.householdId, userId: joinedId, role: 'MEMBER' } });
  await prisma.session.create({
    data: { id: newId(), userId: joinedId, tokenHash: `h-${newId()}`, userAgent: PHONE, expiresAt: new Date(now.getTime() + 86_400_000) },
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
  it('mostra a senha trocada, o acesso dado a uma IA, o aparelho novo e a tarefa que desistiu', async () => {
    const drafts = await collect();
    const kinds = drafts.map((d) => d.kind).sort();
    // One new device only: not the browser update, not the credential of the AI, not the first device of who joined.
    expect(kinds).toEqual(['JOB_GAVE_UP', 'NEW_DEVICE', 'SECURITY_AI_ACCESS', 'SECURITY_PASSWORD'].sort());
    expect(drafts.find((d) => d.kind === 'SECURITY_PASSWORD')?.userId).toBe(userId);
    expect(drafts.find((d) => d.kind === 'SECURITY_AI_ACCESS')?.userId).toBe(userId);
    expect(drafts.find((d) => d.kind === 'NEW_DEVICE')).toMatchObject({ userId, key: `device:${userId}:safari-ios` });
    expect(drafts.find((d) => d.kind === 'JOB_GAVE_UP')?.params).toEqual({ name: 'sintetico.tarefa' });
    expect(JSON.stringify(drafts)).not.toContain('Mozilla');
  });

  it('terminar a sessão do aparelho novo fecha o alerta', async () => {
    await prisma.session.update({ where: { id: phoneSessionId }, data: { revokedAt: new Date() } });
    expect((await collect()).map((d) => d.kind)).not.toContain('NEW_DEVICE');
  });
});
