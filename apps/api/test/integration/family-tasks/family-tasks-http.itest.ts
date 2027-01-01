/** Family tasks over HTTP against a real PostgreSQL (ADR-0065). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueApiToken } from '../../../src/platform/cli/api-token';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const PATH = '/api/v1/family-tasks';

let t: TestApp;
let a: Session;
let b: Session;
let key: string;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  await t.prisma.appInstallation.upsert({
    where: { key: 'family-tasks' },
    update: { active: true },
    create: { key: 'family-tasks', active: true },
  });
  a = await signUp(t, 'Tarefas A');
  b = await signUp(t, 'Tarefas B');
  const { email } = await t.prisma.user.findUniqueOrThrow({ where: { id: a.userId }, select: { email: true } });
  key = await issueApiToken(t.prisma, email, 1, { tasks: true });
});

afterAll(async () => {
  await t?.prisma.familyTask.deleteMany({});
  await t?.prisma.appInstallation.deleteMany({ where: { key: 'family-tasks' } });
  await t?.close();
});

const create = (title: unknown, session = a) => t.http().post(PATH).set('Cookie', session.cookie).send({ title });
const setStatus = (id: string, status: string, session = a) =>
  t.http().post(`${PATH}/${id}/status`).set('Cookie', session.cookie).send({ status });
const list = async (session = a, query = '') => (await t.http().get(`${PATH}${query}`).set('Cookie', session.cookie).expect(200)).body;

describe('family tasks (HTTP)', () => {
  it('needs a session', async () => {
    await t.http().get(PATH).expect(401);
    await t.http().post(PATH).send({ title: 'Sintética' }).expect(401);
  });

  it('keeps one planned task however many times, and however close together, it is asked for', async () => {
    const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => create(i % 2 ? 'Regar  as plantas' : 'regar as PLANTAS')));
    expect(answers.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(new Set(answers.map((r) => r.body.task.id)).size).toBe(1);
    expect(answers.filter((r) => r.body.status === 'created')).toHaveLength(1);
    expect((await list()).planned).toHaveLength(1);
  });

  it('is done once, may then be planned again, and an undo that would repeat a planned task is refused', async () => {
    const first = (await create('Levar o lixo')).body.task;
    const done = (await setStatus(first.id, 'DONE').expect(200)).body.task;
    expect(done).toMatchObject({ status: 'DONE', doneBy: expect.any(String), doneAt: expect.any(String) });
    expect((await setStatus(first.id, 'DONE').expect(200)).body.task.doneAt).toBe(done.doneAt);

    const second = await create('Levar o lixo').expect(201);
    expect(second.body.status).toBe('created');
    expect((await setStatus(first.id, 'PLANNED').expect(409)).body.messageCode).toBe('FAMILY_TASKS_DUPLICATE');

    await setStatus(second.body.task.id, 'DONE').expect(200);
    const reopened = (await setStatus(first.id, 'PLANNED').expect(200)).body.task;
    expect(reopened).toMatchObject({ status: 'PLANNED', doneAt: null, doneBy: null });
  });

  it('refuses a text that cannot be used and a state that does not exist', async () => {
    for (const title of ['   ', 'x'.repeat(201), 'com\0nulo', 5]) await create(title).expect(400);
    const { id } = (await create('Estado')).body.task;
    await setStatus(id, 'DOING').expect(400);
  });

  it('corrects the text, but not into a task already planned', async () => {
    const { id } = (await create('Comprar lampadas')).body.task;
    const rename = (title: string) => t.http().patch(`${PATH}/${id}`).set('Cookie', a.cookie).send({ title });
    expect((await rename('Comprar lâmpadas').expect(200)).body.task.title).toBe('Comprar lâmpadas');
    await create('Outra');
    await rename('outra').expect(409);
  });

  it('leaves out old done tasks and says so', async () => {
    const { id } = (await create('Antiga')).body.task;
    await setStatus(id, 'DONE');
    await t.prisma.familyTask.update({ where: { id }, data: { doneAt: new Date(Date.now() - 8 * 86_400_000) } });
    const has = (body: { done: { id: string }[] }) => body.done.some((x) => x.id === id);
    const recent = await list();
    expect([has(recent), recent.olderDone]).toEqual([false, true]);
    const all = await list(a, '?done=all');
    expect([has(all), all.olderDone]).toEqual([true, false]);
  });

  it('another household neither sees nor changes a task', async () => {
    const { id } = (await create('Só da casa A')).body.task;
    expect(await list(b, '?done=all')).toEqual({ planned: [], done: [], olderDone: false });
    await setStatus(id, 'DONE', b).expect(404);
    await t.http().patch(`${PATH}/${id}`).set('Cookie', b.cookie).send({ title: 'Mudada' }).expect(404);
    await t.http().delete(`${PATH}/${id}`).set('Cookie', b.cookie).expect(404);
    expect((await create('Só da casa A', b)).body.status).toBe('created');
    expect((await list()).planned.find((x: { id: string }) => x.id === id)).toMatchObject({ title: 'Só da casa A', status: 'PLANNED' });
  });

  it('the AI key creates and completes, is marked as the AI, and cannot correct, delete or read anything else', async () => {
    const auth = ['Authorization', `Bearer ${key}`] as const;
    const task = (
      await t
        .http()
        .post(PATH)
        .set(...auth)
        .send({ title: 'Pedida à IA' })
        .expect(201)
    ).body.task;
    expect(task).toMatchObject({ createdByAi: true, status: 'PLANNED' });
    await t
      .http()
      .post(`${PATH}/${task.id}/status`)
      .set(...auth)
      .send({ status: 'DONE' })
      .expect(200);
    await t
      .http()
      .get(PATH)
      .set(...auth)
      .expect(200);

    await t
      .http()
      .patch(`${PATH}/${task.id}`)
      .set(...auth)
      .send({ title: 'Outra coisa' })
      .expect(403);
    await t
      .http()
      .delete(`${PATH}/${task.id}`)
      .set(...auth)
      .expect(403);
    await t
      .http()
      .get('/api/v1/finance/accounts')
      .set(...auth)
      .expect(403);
    await t
      .http()
      .get('/api/v1/price-tracking/items')
      .set(...auth)
      .expect(403);

    const events = await t.prisma.auditEvent.findMany({ where: { entityId: task.id }, orderBy: { occurredAt: 'asc' } });
    expect(events.map((e) => [e.actorType, e.action])).toEqual([
      ['AI', 'family_task.created'],
      ['AI', 'family_task.status_changed'],
    ]);
    expect(JSON.stringify(events)).not.toContain('Pedida');
  });

  it('the AI key survives a holiday without use, but not its own expiry nor a revocation', async () => {
    const read = () => t.http().get(PATH).set('Authorization', `Bearer ${key}`);
    const where = { userId: a.userId, apiFamilyTasks: true };
    await t.prisma.session.updateMany({ where, data: { lastSeenAt: new Date(Date.now() - 20 * 86_400_000) } });
    await read().expect(200);
    await t.prisma.session.updateMany({ where, data: { expiresAt: new Date(Date.now() - 1000) } });
    await read().expect(401);
    await t.prisma.session.updateMany({ where, data: { expiresAt: new Date(Date.now() + 86_400_000), revokedAt: new Date() } });
    await read().expect(401);
  });

  it('is removed once', async () => {
    const { id } = (await create('Para apagar')).body.task;
    await t.http().delete(`${PATH}/${id}`).set('Cookie', a.cookie).expect(204);
    await t.http().delete(`${PATH}/${id}`).set('Cookie', a.cookie).expect(404);
  });
});
