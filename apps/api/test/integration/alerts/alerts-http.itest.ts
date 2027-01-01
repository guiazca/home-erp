/** Central de alertas over HTTP and the collector, against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlertCollector } from '../../../src/platform/alerts/alert-collector';
import { AlertSources } from '../../../src/platform/alerts/alert-sources';
import type { AlertDraft, AlertSource } from '../../../src/platform/alerts/alert-source';
import { AlertsService } from '../../../src/platform/alerts/alerts.service';
import { newId } from '../../../src/shared/id';
import { issueApiToken } from '../../../src/platform/cli/api-token';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const PATH = '/api/v1/alerts';
const APP = 'alerts-test';
const NOW = new Date('2027-01-10T08:00:00Z');

let t: TestApp;
let a: Session; // household A, OWNER
let b: Session; // household B, OWNER
let member: Session; // household A, MEMBER
let viewer: Session; // household A, VIEWER
let aiKey: string;
let drafts: AlertDraft[] = [];
let failing = false;
/** The household the synthetic source speaks for: a real source only ever sees its own. */
let scopeHousehold = '';
const source: AlertSource = {
  app: APP,
  collect: async (ctx) => {
    if (failing) throw new Error('synthetic failure');
    return ctx.householdId === scopeHousehold ? drafts : [];
  },
};

const get = (session: Session) => t.http().get(PATH).set('Cookie', session.cookie);
const markRead = (session: Session, ids: string[]) => t.http().post(`${PATH}/read`).set('Cookie', session.cookie).send({ ids });
/** Only the households of this file: the database is shared, and a pass over all of them is slow and not ours to make. */
let households: string[] = [];
const collect = (now = NOW) => t.app.get(AlertCollector).run(now, households);

/**
 * Signs a new person up, then moves that membership into the owner's household. Invites are for the
 * instance administrator only, and the shared test database does not say who that is.
 */
async function inviteMember(owner: Session, label: string, role: 'MEMBER' | 'VIEWER'): Promise<Session> {
  const who = await signUp(t, label);
  await t.prisma.householdMembership.updateMany({
    where: { userId: who.userId },
    data: { householdId: await householdIdOf(owner), role, personId: null },
  });
  return who;
}

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  await t.prisma.appInstallation.upsert({ where: { key: APP }, update: { active: true }, create: { key: APP, active: true } });
  t.app.get(AlertSources).register(source);
  a = await signUp(t, 'Alertas A');
  b = await signUp(t, 'Alertas B');
  member = await inviteMember(a, 'Alertas Membro', 'MEMBER');
  viewer = await inviteMember(a, 'Alertas Leitora', 'VIEWER');
  scopeHousehold = await householdIdOf(a);
  households = [scopeHousehold, await householdIdOf(b)];
  const { email } = await t.prisma.user.findUniqueOrThrow({ where: { id: a.userId }, select: { email: true } });
  aiKey = await issueApiToken(t.prisma, email, 1);
}, 60_000);

afterAll(async () => {
  // Reads go with their alerts (cascade). Only this file's households: the database is shared.
  await t?.prisma.alert.deleteMany({ where: { householdId: { in: households } } });
  await t?.prisma.appInstallation.deleteMany({ where: { key: APP } });
  await t?.close();
});

describe('central de alertas (HTTP e recolha)', () => {
  it('needs a session to see or mark alerts', async () => {
    await t.http().get(PATH).expect(401);
    await t
      .http()
      .post(`${PATH}/read`)
      .send({ ids: [newId()] })
      .expect(401);
  });

  it('shows to a household only its own alerts, and the alerts of the other households stay out', async () => {
    drafts = [{ key: 'bill:a:1', kind: 'BILL_DUE', params: { name: 'Luz', date: '2027-01-20' }, link: '/calendario' }];
    await collect();
    const mine = (await get(a).expect(200)).body.alerts;
    expect(mine.map((x: { params: { name: string } }) => x.params.name)).toEqual(['Luz']);
    expect((await get(b).expect(200)).body.alerts).toEqual([]);
  });

  it('a person can mark an alert of the household as read, and another household cannot mark it or see it', async () => {
    const [alert] = (await get(a)).body.alerts;
    await markRead(b, [alert.id]).expect(204);
    expect((await get(a)).body.alerts[0].readAt).toBeNull();
    await markRead(a, [alert.id]).expect(204);
    expect((await get(a)).body.alerts[0].readAt).not.toBeNull();
  });

  it('a viewer reads and marks alerts too, but an AI credential is refused', async () => {
    const [alert] = (await get(a)).body.alerts;
    await markRead(viewer, [alert.id]).expect(204);
    await t.http().get(PATH).set('Authorization', `Bearer ${aiKey}`).expect(403);
    await t
      .http()
      .post(`${PATH}/read`)
      .set('Authorization', `Bearer ${aiKey}`)
      .send({ ids: [alert.id] })
      .expect(403);
  });

  it('refuses a body that is not a list of identifiers', async () => {
    for (const body of [{}, { ids: [] }, { ids: ['nao-e-uuid'] }, { ids: Array(201).fill(newId()) }]) {
      await t.http().post(`${PATH}/read`).set('Cookie', a.cookie).send(body).expect(400);
    }
  });

  it('keeps a personal alert for its person, within the household', async () => {
    drafts = [{ key: 'game:a:x', kind: 'GAME_FREE', params: { name: 'Jogo' }, link: '/jogos-gratis', userId: a.userId }];
    await collect();
    expect((await get(a)).body.alerts.map((x: { kind: string }) => x.kind)).toContain('GAME_FREE');
    expect((await get(member)).body.alerts.map((x: { kind: string }) => x.kind)).not.toContain('GAME_FREE');
    expect((await get(viewer)).body.alerts.map((x: { kind: string }) => x.kind)).not.toContain('GAME_FREE');
  });

  it('closes what is no longer true, and reopens it unread when it comes back', async () => {
    drafts = [];
    await collect();
    expect((await get(a)).body.alerts.map((x: { kind: string }) => x.kind)).not.toContain('BILL_DUE');

    drafts = [{ key: 'bill:a:1', kind: 'BILL_DUE', params: { name: 'Luz', date: '2027-01-20' }, link: '/calendario' }];
    await collect();
    const [back] = (await get(a)).body.alerts.filter((x: { kind: string }) => x.kind === 'BILL_DUE');
    expect(back.readAt).toBeNull();
  });

  it('a source that fails closes nothing', async () => {
    const before = (await get(a)).body.alerts.length;
    failing = true;
    await collect();
    failing = false;
    expect((await get(a)).body.alerts.length).toBe(before);
  });

  it('an application that is switched off shows nothing and is not asked', async () => {
    await t.prisma.appInstallation.update({ where: { key: APP }, data: { active: false } });
    expect((await get(a)).body.alerts).toEqual([]);
    await t.prisma.appInstallation.update({ where: { key: APP }, data: { active: true } });
  });

  it('two runs at the same time create each alert once', async () => {
    const fresh: AlertDraft = { key: 'race:1', kind: 'BILL_DUE', params: { name: 'Corrida' }, link: '/calendario' };
    const householdId = await householdIdOf(a);
    await Promise.all(Array.from({ length: 5 }, () => t.app.get(AlertsService).reconcile(APP, householdId, [fresh], NOW)));
    expect(await t.prisma.alert.count({ where: { key: 'race:1' } })).toBe(1);
  });
});

async function householdIdOf(s: Session): Promise<string> {
  return (await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: s.userId }, select: { householdId: true } })).householdId;
}
