/** Price tracker against a real PostgreSQL: persistence and household isolation. Synthetic data only. */
import { afterAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from '../helpers';
import { PriceTrackingService } from '../../../src/modules/price-tracking/application/price-tracking.service';
import { PrismaPriceTrackingRepository } from '../../../src/modules/price-tracking/infrastructure/prisma-price-tracking.repository';
import { newId } from '../../../src/shared/id';

const { prisma } = connect();
const repo = new PrismaPriceTrackingRepository(prisma);

const PAGE = 'https://loja-teste.example.eu/produto/1';
const page = (price: string) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    name: 'Produto sintético',
    offers: { '@type': 'Offer', price, priceCurrency: 'EUR', availability: 'https://schema.org/InStock' },
  })}</script></head></html>`;

let currentPrice = '60.00';
const service = new PriceTrackingService({
  repo,
  fetch: {
    resolve: () => Promise.resolve(['93.184.216.34']),
    transport: (url) => {
      const text = page(currentPrice);
      return Promise.resolve({
        status: 200,
        headers: {},
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(text));
            c.close();
          },
        }),
      });
    },
  },
  now: () => new Date(),
  newId,
  // The first read is run by the test itself, so the queued job is only acknowledged.
  queue: { enqueue: () => Promise.resolve('job-teste') },
});

const households: string[] = [];

afterAll(async () => {
  await prisma.household.deleteMany({ where: { id: { in: households } } });
});

/** Adds a product as the application does: queued first, then read by the job. */
async function addRead(householdId: string, url: string) {
  const requested = await service.requestItem(householdId, url);
  if (requested.status === 'rejected') throw new Error(requested.reason);
  await service.refreshItem(householdId, requested.item.id);
  const item = (await service.listItems(householdId)).find((i) => i.id === requested.item.id)!;
  return { status: requested.status === 'queued' ? ('created' as const) : ('existing' as const), item };
}

describe('price tracking persistence', () => {
  it('stores the item, its first observation and a target alert, read back as decimals', async () => {
    const a = await makeHousehold(prisma, 'PT-A');
    households.push(a.householdId);
    currentPrice = '60.00';
    const added = await addRead(a.householdId, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');

    await service.setTarget(a.householdId, added.item.id, '50.00', 'EUR');
    currentPrice = '49.90';
    await expect(service.refreshItem(a.householdId, added.item.id)).resolves.toMatchObject({ ok: true, alerted: true });

    const stored = await repo.findItem(a.householdId, added.item.id);
    expect(stored).toMatchObject({ lastPrice: '49.9', targetPrice: '50', currency: 'EUR' });
    // 60.00 -> 49.90 both reaches the target and lowers the price: one alert for each reason.
    const alerts = await prisma.priceTrackingAlert.findMany({ where: { householdId: a.householdId, itemId: added.item.id } });
    expect(alerts.map((alert) => alert.reason).sort()).toEqual(['PRICE_DROP', 'TARGET_REACHED']);
    const observations = await prisma.priceTrackingObservation.count({ where: { itemId: added.item.id } });
    expect(observations).toBe(2);
  });
});

describe('price tracking household isolation', () => {
  it('a second household sees none of the first household\u2019s items, observations or alerts', async () => {
    const a = await makeHousehold(prisma, 'PT-A2');
    const b = await makeHousehold(prisma, 'PT-B2');
    households.push(a.householdId, b.householdId);
    currentPrice = '30.00';
    const added = await addRead(a.householdId, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    const observationsBefore = await prisma.priceTrackingObservation.count({ where: { itemId: added.item.id } });

    expect(await service.listItems(b.householdId)).toEqual([]);
    expect(await repo.findItem(b.householdId, added.item.id)).toBeNull();
    await expect(service.refreshItem(b.householdId, added.item.id)).resolves.toBeNull();
    await expect(service.setTarget(b.householdId, added.item.id, '10.00', 'EUR')).resolves.toBeNull();

    // Even a raw update that names the other household's id is refused and leaves the row unchanged.
    await expect(repo.updateItem(b.householdId, added.item.id, { lastFailureReason: 'indevido' })).rejects.toThrow(
      'price-tracking item not found for this household',
    );
    const row = await prisma.priceTrackingItem.findUnique({ where: { id: added.item.id } });
    expect(row?.lastFailureReason).toBeNull();
    expect(row?.targetPrice).toBeNull();

    // The other household gains no observations and no alerts from those calls (senior review L5-07).
    expect(await prisma.priceTrackingObservation.count({ where: { itemId: added.item.id } })).toBe(observationsBefore);
    expect(await prisma.priceTrackingAlert.count({ where: { householdId: b.householdId } })).toBe(0);
  });

  it('the same URL can be tracked by two households as two separate items', async () => {
    const a = await makeHousehold(prisma, 'PT-A3');
    const b = await makeHousehold(prisma, 'PT-B3');
    households.push(a.householdId, b.householdId);
    currentPrice = '12.00';
    const first = await addRead(a.householdId, PAGE);
    const second = await addRead(b.householdId, PAGE);
    expect(first.status).toBe('created');
    expect(second.status).toBe('created');
    if (first.status !== 'created' || second.status !== 'created') return;
    expect(first.item.id).not.toBe(second.item.id);
  });
});
