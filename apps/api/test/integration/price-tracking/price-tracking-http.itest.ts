/** Price tracker over HTTP against a real PostgreSQL: routes, validation and household isolation. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';
import { PrismaPriceTrackingRepository } from '../../../src/modules/price-tracking/infrastructure/prisma-price-tracking.repository';
import { newId } from '../../../src/shared/id';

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
});
