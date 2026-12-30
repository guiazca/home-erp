/** Game wishlist over HTTP against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Wishlist } from '../../../src/modules/game-deals/wishlist/wishlist';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const PATH = '/api/v1/game-deals/wishlist';

let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  // The application is not installed by default (ADR-0060).
  await t.prisma.appInstallation.upsert({
    where: { key: 'game-deals' },
    update: { active: true },
    create: { key: 'game-deals', active: true },
  });
  a = await signUp(t, 'Lista A');
  b = await signUp(t, 'Lista B');
});

afterAll(async () => {
  await t?.prisma.wishlistEntry.deleteMany({});
  await t?.prisma.appInstallation.deleteMany({ where: { key: 'game-deals' } });
  await t?.close();
});

describe('game wishlist (HTTP)', () => {
  it('needs a session', async () => {
    await t.http().get(PATH).expect(401);
    await t.http().post(PATH).send({ title: 'Synthetic' }).expect(401);
  });

  it('adds a game once, even when it is repeated in another case', async () => {
    const first = await t.http().post(PATH).set('Cookie', a.cookie).send({ title: '  Synthetic   Game ' }).expect(201);
    const again = await t.http().post(PATH).set('Cookie', a.cookie).send({ title: 'synthetic game' }).expect(201);

    expect(first.body).toMatchObject({ title: 'Synthetic Game' });
    expect(again.body.id).toBe(first.body.id);
    const list = await t.http().get(PATH).set('Cookie', a.cookie).expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('refuses an empty or too long title', async () => {
    await t.http().post(PATH).set('Cookie', a.cookie).send({ title: '   ' }).expect(400);
    await t
      .http()
      .post(PATH)
      .set('Cookie', a.cookie)
      .send({ title: 'x'.repeat(201) })
      .expect(400);
    await t.http().post(PATH).set('Cookie', a.cookie).send({}).expect(400);
  });

  it('is not seen nor removed by another household', async () => {
    const list = await t.http().get(PATH).set('Cookie', a.cookie).expect(200);
    const id = list.body[0].id as string;

    expect((await t.http().get(PATH).set('Cookie', b.cookie).expect(200)).body).toEqual([]);
    await t.http().delete(`${PATH}/${id}`).set('Cookie', b.cookie).expect(404);
    expect((await t.http().get(PATH).set('Cookie', a.cookie).expect(200)).body).toHaveLength(1);
  });

  it('is not shared with another person of the same household', async () => {
    const wishlist = new Wishlist(t.prisma);
    await wishlist.add({ householdId: a.householdId, userId: a.userId }, 'Only A', new Date());

    expect(await wishlist.list({ householdId: a.householdId, userId: b.userId })).toEqual([]);
    expect((await wishlist.list({ householdId: a.householdId, userId: a.userId })).map((e) => e.title)).toContain('Only A');
  });

  it('is removed by its owner and answers not found afterwards', async () => {
    const list = await t.http().get(PATH).set('Cookie', a.cookie).expect(200);
    const id = list.body[0].id as string;

    await t.http().delete(`${PATH}/${id}`).set('Cookie', a.cookie).expect(204);
    await t.http().delete(`${PATH}/${id}`).set('Cookie', a.cookie).expect(404);
    await t.http().delete(`${PATH}/not-a-uuid`).set('Cookie', a.cookie).expect(404);
  });
});
