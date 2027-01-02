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
let householdA = '';
let householdB = '';
let accountId = '';
let previous: Record<string, boolean | null> = {};

const list = async (s: Session) =>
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
  const now = new Date();
  const today = todayIn('Europe/Lisbon', now);

  await t.prisma.investmentAsset.create({
    data: {
      id: newId(),
      householdId: householdA,
      assetClass: 'CDB',
      name: 'CDB sintetico',
      currency: 'BRL',
      maturityDate: addDays(today, 5),
    },
  });
  await t.prisma.downloadJob.create({
    data: {
      id: newId(),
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

  it('o Gmail a religar só aparece ao titular da conta', async () => {
    expect(kinds(await list(a))).toContain('MAIL_RECONNECT');
    expect(kinds(await list(b))).not.toContain('MAIL_RECONNECT');
    expect(kinds(await list(b))).not.toContain('VIDEO_FAILED');
  });

  it('fecha o alerta de Gmail quando a ligação volta', async () => {
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncError: null } });
    await t.app.get(AlertCollector).run(new Date(), [householdA]);
    expect(kinds(await list(a))).not.toContain('MAIL_RECONNECT');
    expect(kinds(await list(a))).toContain('VIDEO_FAILED');
  });
});
