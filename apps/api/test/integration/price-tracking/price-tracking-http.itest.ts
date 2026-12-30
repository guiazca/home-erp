/** Price tracker over HTTP against a real PostgreSQL: routes, validation and household isolation. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';
import { PrismaPriceTrackingRepository } from '../../../src/modules/price-tracking/infrastructure/prisma-price-tracking.repository';
import { newId } from '../../../src/shared/id';
import { issueApiToken } from '../../../src/platform/cli/api-token';

const SHOP = 'https://loja-teste.example.eu/produto/http';
let t: TestApp;
let owner: Session;
let other: Session;
let itemId: string;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Preços Dono');
  other = await signUp(t, 'Preços Outra');
  const repo = new PrismaPriceTrackingRepository(t.prisma);
  itemId = newId();
  const now = new Date('2026-12-24T08:00:00Z');
  await repo.insertItem({
    id: itemId,
    householdId: owner.householdId,
    sourceUrl: SHOP,
    storeKey: 'structured-data',
    name: 'Produto sintético',
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '24.9',
    availability: 'IN_STOCK',
    targetPrice: null,
    targetCurrency: null,
    lastCheckedAt: now,
    lastFailureReason: null,
    status: 'ACTIVE',
    createdAt: now,
  });
  await repo.insertObservation({
    id: newId(),
    householdId: owner.householdId,
    itemId,
    price: '24.9',
    currency: 'EUR',
    availability: 'IN_STOCK',
    checkedAt: now,
    origin: 'fetch',
  });
});

afterAll(async () => {
  await t.close();
});

describe('price tracking routes', () => {
  it('refuses requests without a session', async () => {
    await t.http().get('/api/v1/price-tracking/items').expect(401);
  });

  it('lists only the household items, without the household id', async () => {
    const res = await t.http().get('/api/v1/price-tracking/items').set('Cookie', owner.cookie).expect(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ id: itemId, name: 'Produto sintético', lastPrice: '24.9' });
    expect(res.body.items[0]).not.toHaveProperty('householdId');

    const otherRes = await t.http().get('/api/v1/price-tracking/items').set('Cookie', other.cookie).expect(200);
    expect(otherRes.body.items).toEqual([]);
  });

  it('returns the price history of the household item', async () => {
    const res = await t.http().get(`/api/v1/price-tracking/items/${itemId}/observations`).set('Cookie', owner.cookie).expect(200);
    expect(res.body.observations).toEqual([
      expect.objectContaining({ price: '24.9', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-24T08:00:00.000Z' }),
    ]);
  });

  it('answers not found for another household, for history and for the target', async () => {
    await t.http().get(`/api/v1/price-tracking/items/${itemId}/observations`).set('Cookie', other.cookie).expect(404);
    await t
      .http()
      .patch(`/api/v1/price-tracking/items/${itemId}/target`)
      .set('Cookie', other.cookie)
      .send({ targetPrice: '20.00', targetCurrency: 'EUR' })
      .expect(404);
  });

  it('sets and clears the target, and refuses an invalid one', async () => {
    const set = await t
      .http()
      .patch(`/api/v1/price-tracking/items/${itemId}/target`)
      .set('Cookie', owner.cookie)
      .send({ targetPrice: '20.00', targetCurrency: 'EUR' })
      .expect(200);
    expect(set.body.item).toMatchObject({ targetPrice: '20', targetCurrency: 'EUR' });

    await t
      .http()
      .patch(`/api/v1/price-tracking/items/${itemId}/target`)
      .set('Cookie', owner.cookie)
      .send({ targetPrice: 'vinte', targetCurrency: 'EUR' })
      .expect(400);

    const cleared = await t
      .http()
      .patch(`/api/v1/price-tracking/items/${itemId}/target`)
      .set('Cookie', owner.cookie)
      .send({ targetPrice: null, targetCurrency: null })
      .expect(200);
    expect(cleared.body.item).toMatchObject({ targetPrice: null, targetCurrency: null });
  });

  it('rejects an item id that is not a UUID', async () => {
    await t.http().get('/api/v1/price-tracking/items/nao-e-uuid/observations').set('Cookie', owner.cookie).expect(400);
  });

  it('records an AI price once per key: it becomes the last price, alerts once, is marked and audited (ADR-0062)', async () => {
    const send = (cookie: string, body: object) =>
      t.http().post(`/api/v1/price-tracking/items/${itemId}/observations`).set('Cookie', cookie).send(body);
    const report = { price: '19.90', currency: 'EUR', idempotencyKey: 'synthetic-report-1' };

    const first = await send(owner.cookie, report).expect(201);
    expect(first.body.observation).toMatchObject({ price: '19.9', currency: 'EUR', origin: 'ai' });
    const repeated = await send(owner.cookie, report).expect(201);
    expect(repeated.body.observation.id).toBe(first.body.observation.id);
    await send(owner.cookie, { ...report, price: '18.00' }).expect(409);
    await send(owner.cookie, { price: '19,90', currency: 'EUR' }).expect(400);
    await send(other.cookie, { ...report, idempotencyKey: 'synthetic-report-2' }).expect(404);

    const history = await t.http().get(`/api/v1/price-tracking/items/${itemId}/observations`).set('Cookie', owner.cookie).expect(200);
    expect(history.body.observations.map((o: { origin: string }) => o.origin)).toEqual(['fetch', 'ai']);
    const items = await t.http().get('/api/v1/price-tracking/items').set('Cookie', owner.cookie).expect(200);
    expect(items.body.items[0]).toMatchObject({ lastPrice: '19.9' });
    const drops = await t.prisma.priceTrackingAlert.findMany({ where: { itemId, reason: 'PRICE_DROP' } });
    expect(drops).toHaveLength(1);
    const audit = await t.prisma.auditEvent.findMany({ where: { entityId: first.body.observation.id } });
    expect(audit).toEqual([expect.objectContaining({ actorType: 'AI', action: 'price_tracking.observation_recorded' })]);
  });

  it('pauses and resumes the household item, and answers not found for another household', async () => {
    const setStatus = (cookie: string, status: string) =>
      t.http().patch(`/api/v1/price-tracking/items/${itemId}/status`).set('Cookie', cookie).send({ status });

    await setStatus(other.cookie, 'PAUSED').expect(404);
    const paused = await setStatus(owner.cookie, 'PAUSED').expect(200);
    expect(paused.body.item).toMatchObject({ id: itemId, status: 'PAUSED' });
    expect(paused.body.item).not.toHaveProperty('householdId');

    const stored = await t.prisma.priceTrackingItem.findUnique({ where: { id: itemId } });
    expect(stored?.status).toBe('PAUSED');
    const listed = await t.http().get('/api/v1/price-tracking/items').set('Cookie', owner.cookie).expect(200);
    expect(listed.body.items[0]).toMatchObject({ status: 'PAUSED' });

    await setStatus(owner.cookie, 'SUSPENSO').expect(400);
    await setStatus(owner.cookie, 'ACTIVE').expect(200);
  });

  it('lists and marks the household alert as read, and hides it from another household', async () => {
    const repo = new PrismaPriceTrackingRepository(t.prisma);
    const alertId = newId();
    await repo.insertAlert({
      id: alertId,
      householdId: owner.householdId,
      itemId,
      reason: 'TARGET_REACHED',
      price: '19.90',
      currency: 'EUR',
      createdAt: new Date('2026-12-24T08:00:00Z'),
    });
    const read = (cookie: string) => t.http().patch(`/api/v1/price-tracking/alerts/${alertId}/read`).set('Cookie', cookie);

    const hidden = await t.http().get('/api/v1/price-tracking/alerts').set('Cookie', other.cookie).expect(200);
    expect(hidden.body.alerts).toEqual([]);
    await read(other.cookie).expect(404);

    const first = await read(owner.cookie).expect(200);
    const again = await read(owner.cookie).expect(200);
    expect(again.body.alert.readAt).toBe(first.body.alert.readAt);
    const listed = await t.http().get('/api/v1/price-tracking/alerts').set('Cookie', owner.cookie).expect(200);
    expect(listed.body.alerts).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: alertId, price: '19.9', reason: 'TARGET_REACHED' })]),
    );
  });
});

describe('asking for a product to be tracked', () => {
  const add = (session: Session, url: string) => t.http().post('/api/v1/price-tracking/items').set('Cookie', session.cookie).send({ url });

  it('queues the first read, answers the same item when repeated, and keeps households apart', async () => {
    const url = 'https://loja-pedido.example.eu/produto/novo';
    const first = await add(owner, url).expect(202);
    expect(first.body).toMatchObject({ status: 'queued', item: { sourceUrl: url, lastPrice: null, status: 'ACTIVE' } });
    expect(first.body.item).not.toHaveProperty('householdId');

    const again = await add(owner, url).expect(202);
    expect(again.body).toMatchObject({ status: 'existing', item: { id: first.body.item.id } });

    const elsewhere = await add(other, url).expect(202);
    expect(elsewhere.body.status).toBe('queued');
    expect(elsewhere.body.item.id).not.toBe(first.body.item.id);
    expect(await t.prisma.priceTrackingItem.count({ where: { sourceUrl: url } })).toBe(2);
    await t.prisma.priceTrackingItem.deleteMany({ where: { sourceUrl: url } });
  });

  it.each([
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest',
    'http://router.local/',
    'file:///etc/passwd',
    'https://a@loja.example.eu/x',
  ])('refuses %s and stores nothing, so the server never reads the home network', async (url) => {
    const before = await t.prisma.priceTrackingItem.count();
    const res = await add(owner, url).expect(400);
    expect(res.body).toMatchObject({ messageCode: 'PRICE_TRACKING_URL_INVALID' });
    expect(await t.prisma.priceTrackingItem.count()).toBe(before);
  });
});

describe('trying a store that refused the automatic reading again', () => {
  const retry = (session: Session) => t.http().post(`/api/v1/price-tracking/items/${itemId}/retry-store`).set('Cookie', session.cookie);
  const key = () => ({ householdId_storeId: { householdId: owner.householdId, storeId: 'loja-teste.example.eu' } });

  it('is a conflict while the store is not limited, and unknown to another household', async () => {
    expect((await retry(owner).expect(409)).body).toMatchObject({ messageCode: 'PRICE_TRACKING_STORE_NOT_LIMITED' });
    await retry(other).expect(404);
  });

  it('puts the product back in the queue, and changes nothing for another household or a paused product', async () => {
    await t.prisma.priceTrackingStoreState.create({
      data: {
        householdId: owner.householdId,
        storeId: 'loja-teste.example.eu',
        status: 'LIMITED',
        reason: 'ACCESS_DENIED',
        since: new Date(),
      },
    });
    await t.prisma.priceTrackingItem.update({ where: { id: itemId }, data: { lastFailureReason: 'blocked', status: 'PAUSED' } });

    await retry(other).expect(404);
    expect((await retry(owner).expect(409)).body).toMatchObject({ messageCode: 'PRICE_TRACKING_ITEM_PAUSED' });
    expect(await t.prisma.priceTrackingStoreState.findUniqueOrThrow({ where: key() })).toMatchObject({ status: 'LIMITED' });

    await t.prisma.priceTrackingItem.update({ where: { id: itemId }, data: { status: 'ACTIVE' } });
    const res = await retry(owner).expect(202);
    expect(res.body.item).toMatchObject({ id: itemId, lastFailureReason: 'pending' });
    expect((await t.prisma.priceTrackingStoreState.findUniqueOrThrow({ where: key() })).status).toBe('ACTIVE');
  });
});

describe('a read-only AI credential (ADR-0034)', () => {
  it('reads its own household prices and alerts, never another household, and writes nothing', async () => {
    const mine = { Authorization: `Bearer ${await issueApiToken(t.prisma, owner.email, 1)}` };
    const theirs = { Authorization: `Bearer ${await issueApiToken(t.prisma, other.email, 1)}` };

    const items = await t.http().get('/api/v1/price-tracking/items').set(mine).expect(200);
    expect(items.body.items.map((i: { id: string }) => i.id)).toEqual([itemId]);
    await t.http().get(`/api/v1/price-tracking/items/${itemId}/observations`).set(mine).expect(200);
    await t.http().get('/api/v1/price-tracking/alerts').set(mine).expect(200);

    expect((await t.http().get('/api/v1/price-tracking/items').set(theirs).expect(200)).body.items).toEqual([]);
    expect((await t.http().get('/api/v1/price-tracking/alerts').set(theirs).expect(200)).body.alerts).toEqual([]);
    await t.http().get(`/api/v1/price-tracking/items/${itemId}/observations`).set(theirs).expect(404);

    await t.http().patch(`/api/v1/price-tracking/items/${itemId}/status`).set(mine).send({ status: 'PAUSED' }).expect(403);
  });
});

describe('removing a tracked item', () => {
  it('deletes the item with its history and alerts, for the owner of its household only', async () => {
    const remove = (cookie: string) => t.http().delete(`/api/v1/price-tracking/items/${itemId}`).set('Cookie', cookie);

    await remove(other.cookie).expect(404);
    expect(await t.prisma.priceTrackingItem.count({ where: { id: itemId } })).toBe(1);

    await remove(owner.cookie).expect(204);
    expect(await t.prisma.priceTrackingItem.count({ where: { id: itemId } })).toBe(0);
    expect(await t.prisma.priceTrackingObservation.count({ where: { itemId } })).toBe(0);
    expect(await t.prisma.priceTrackingAlert.count({ where: { itemId } })).toBe(0);
  });
});
