/** Fase 2 das alertas: investimentos a vencer, vídeo falhado e Gmail a religar, contra PostgreSQL real. Dados sintéticos. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlertCollector } from '../../../src/platform/alerts/alert-collector';
import { addDays } from '../../../src/shared/dates';
import { todayIn } from '../../../src/shared/today';
import { newId } from '../../../src/shared/id';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const APPS = ['finance', 'mail', 'video-downloads'];

let t: TestApp;
let a: Session;
let b: Session;
/** A second member of household A, who is not the titular of the mail account. */
let memberCookie = '';
let householdA = '';
let householdB = '';
let accountId = '';
let assetId = '';
let jobId = '';
let previous: Record<string, boolean | null> = {};

const list = async (s: Pick<Session, 'cookie'>) =>
  (await t.http().get('/api/v1/alerts').set('Cookie', s.cookie).expect(200)).body.alerts as Array<{
    kind: string;
    params: Record<string, string>;
    link: string;
  }>;
const kinds = (alerts: Array<{ kind: string }>) => alerts.map((x) => x.kind);

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  for (const key of APPS) {
    const row = await t.prisma.appInstallation.findUnique({ where: { key }, select: { active: true } });
    previous[key] = row ? row.active : null;
    await t.prisma.appInstallation.upsert({ where: { key }, update: { active: true }, create: { key, active: true } });
  }
  a = await signUp(t, 'Alertas Fase 2 A');
  b = await signUp(t, 'Alertas Fase 2 B');
  householdA = (await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: a.userId }, select: { householdId: true } }))
    .householdId;
  householdB = (await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: b.userId }, select: { householdId: true } }))
    .householdId;
  // Joins household A by invitation, through the routes. Only the administrator invites, so A is one for a moment:
  // the database is shared, and the administrator goes back right after.
  const email = `alertasfase2membro.${Math.random().toString(36).slice(2, 10)}@example.test`;
  const { adminUserId } = await t.prisma.instanceSettings.findUniqueOrThrow({ where: { id: 1 }, select: { adminUserId: true } });
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: a.userId } });
  let invite: { body: { token: string } };
  try {
    invite = await t.http().post('/api/v1/invites').set('Cookie', a.cookie).send({ email, expiresInDays: 3, role: 'MEMBER' }).expect(201);
  } finally {
    await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId } });
  }
  const joined = await t
    .http()
    .post('/api/v1/auth/register')
    .send({ email, password: 'senha-fake-123', displayName: 'Pessoa Alertas Fase 2 Membro', inviteToken: invite.body.token })
    .expect(201);
  memberCookie = (joined.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('home_erp_session='))!.split(';')[0]!;
  const memberOf = await t.prisma.householdMembership.findFirstOrThrow({
    where: { userId: joined.body.user.id },
    select: { householdId: true },
  });
  expect(memberOf.householdId).toBe(householdA);

  const now = new Date();
  const today = todayIn('Europe/Lisbon', now);

  assetId = newId();
  jobId = newId();
  await t.prisma.investmentAsset.create({
    data: {
      id: assetId,
      householdId: householdA,
      assetClass: 'CDB',
      name: 'CDB sintetico',
      currency: 'BRL',
      maturityDate: addDays(today, 5),
    },
  });
  await t.prisma.downloadJob.create({
    data: {
      id: jobId,
      householdId: householdA,
      sourceUrl: 'https://video.example/sintetico',
      formatId: 'best',
      title: 'Video sintetico',
      state: 'FAILED',
    },
  });
  const holder = await t.prisma.person.findFirstOrThrow({ where: { membership: { userId: a.userId } }, select: { id: true } });
  accountId = newId();
  await t.prisma.mailAccount.create({
    data: {
      id: accountId,
      householdId: householdA,
      holderPersonId: holder.id,
      provider: 'GMAIL',
      label: 'Correio sintetico',
      status: 'CONNECTED',
      lastSyncError: 'RECONNECT',
    },
  });

  await t.app.get(AlertCollector).run(now, [householdA, householdB]);
}, 60_000);

afterAll(async () => {
  // Only this file's households: the database is shared. Reads go with their alerts.
  await t?.prisma.alert.deleteMany({ where: { householdId: { in: [householdA, householdB] } } });
  await t?.prisma.mailAccount.deleteMany({ where: { householdId: householdA } });
  await t?.prisma.downloadJob.deleteMany({ where: { householdId: householdA } });
  await t?.prisma.investmentAsset.deleteMany({ where: { householdId: householdA } });
  for (const key of APPS) {
    if (previous[key] === null) await t?.prisma.appInstallation.deleteMany({ where: { key } });
    else if (previous[key] !== undefined) await t?.prisma.appInstallation.update({ where: { key }, data: { active: previous[key]! } });
  }
  await t?.app.close();
});

describe('alertas de problemas (fase 2)', () => {
  it('mostra ao agregado o investimento a vencer e o vídeo falhado', async () => {
    const alerts = await list(a);
    expect(kinds(alerts)).toEqual(expect.arrayContaining(['INVESTMENT_MATURITY', 'VIDEO_FAILED']));
    expect(alerts.find((x) => x.kind === 'INVESTMENT_MATURITY')).toMatchObject({
      params: { name: 'CDB sintetico' },
      link: '/investimentos',
    });
    expect(alerts.find((x) => x.kind === 'VIDEO_FAILED')).toMatchObject({ params: { name: 'Video sintetico' }, link: '/videos' });
  });

  it('o Gmail a religar só aparece ao titular da conta, e não a outro membro da mesma casa', async () => {
    expect(kinds(await list(a))).toContain('MAIL_RECONNECT');
    const member = kinds(await list({ cookie: memberCookie }));
    expect(member).toEqual(expect.arrayContaining(['INVESTMENT_MATURITY', 'VIDEO_FAILED']));
    expect(member).not.toContain('MAIL_RECONNECT');
  });

  it('a outra casa não vê nenhum destes alertas', async () => {
    const other = kinds(await list(b));
    for (const kind of ['MAIL_RECONNECT', 'VIDEO_FAILED', 'INVESTMENT_MATURITY']) expect(other).not.toContain(kind);
  });

  it('fecha o alerta de Gmail quando a ligação volta', async () => {
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncError: null } });
    await t.app.get(AlertCollector).run(new Date(), [householdA]);
    expect(kinds(await list(a))).not.toContain('MAIL_RECONNECT');
    expect(kinds(await list(a))).toContain('VIDEO_FAILED');
  });

  it('fecha o do investimento quando é arquivado, e o do vídeo quando se tenta de novo', async () => {
    await t.prisma.investmentAsset.update({ where: { id: assetId }, data: { status: 'ARCHIVED' } });
    await t.prisma.downloadJob.update({ where: { id: jobId }, data: { state: 'QUEUED' } });
    await t.app.get(AlertCollector).run(new Date(), [householdA]);
    const after = kinds(await list(a));
    expect(after).not.toContain('INVESTMENT_MATURITY');
    expect(after).not.toContain('VIDEO_FAILED');
  });
});
