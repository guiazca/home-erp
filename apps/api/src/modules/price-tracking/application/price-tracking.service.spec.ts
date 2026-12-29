import { describe, expect, it, vi } from 'vitest';
import { type FetchDeps, type RawResponse } from '../extraction';
import { InMemoryPriceTrackingRepository } from './in-memory-repository';
import { PriceTrackingService } from './price-tracking.service';
import { StoreThrottle } from '../jobs/store-throttle';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const PAGE = 'https://shop.example.eu/produto/1';

function body(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  });
}

const productPage = (price: string, currency = 'EUR') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    name: 'Auscultador',
    image: 'https://shop.example.eu/a.jpg',
    offers: { '@type': 'Offer', price, priceCurrency: currency, availability: 'https://schema.org/InStock' },
  })}</script></head></html>`;

function world(pages: Record<string, () => RawResponse>, throttle?: StoreThrottle) {
  const calls: string[] = [];
  const fetchDeps: FetchDeps = {
    resolve: () => Promise.resolve(['93.184.216.34']),
    transport: (url) => {
      calls.push(url);
      const make = pages[url];
      if (!make) return Promise.reject(new Error(`sem rota ${url}`));
      return Promise.resolve(make());
    },
  };
  const repo = new InMemoryPriceTrackingRepository();
  let n = 0;
  const service = new PriceTrackingService({
    repo,
    fetch: fetchDeps,
    throttle,
    now: () => new Date('2026-12-24T08:00:00Z'),
    newId: () => `id-${++n}`,
    queue: { enqueue: () => Promise.resolve('job-teste') },
  });
  return { service, repo, calls };
}

const ok = (text: string): RawResponse => ({ status: 200, headers: {}, body: body(text) });

describe('PriceTrackingService.addItem', () => {
  it('creates the item and records the first observation', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const result = await service.addItem(HOUSE_A, PAGE);
    expect(result).toMatchObject({ status: 'created', item: { name: 'Auscultador', lastPrice: '24.9', currency: 'EUR' } });
    expect(repo.observations).toHaveLength(1);
    expect(repo.observations[0]).toMatchObject({ price: '24.9', currency: 'EUR', householdId: HOUSE_A });
  });

  it('returns the existing item for the same URL without fetching again', async () => {
    const { service, calls } = world({ [PAGE]: () => ok(productPage('24.90')) });
    await service.addItem(HOUSE_A, PAGE);
    const before = calls.length;
    const second = await service.addItem(HOUSE_A, PAGE);
    expect(second.status).toBe('existing');
    expect(calls.length).toBe(before);
  });

  it('creates its own item when another household already tracks the same URL', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('24.90')) });
    await service.addItem(HOUSE_A, PAGE);
    const second = await service.addItem(HOUSE_B, PAGE);
    expect(second.status).toBe('created');
    if (second.status !== 'created') return;
    expect(second.item.householdId).toBe(HOUSE_B);
    expect(await repo.listItems(HOUSE_A)).toHaveLength(1);
    expect(await repo.listItems(HOUSE_B)).toHaveLength(1);
  });

  it('rejects a private address before any request', async () => {
    const { service, calls } = world({});
    await expect(service.addItem(HOUSE_A, 'http://192.168.0.10/produto')).resolves.toEqual({ status: 'rejected', reason: 'host' });
    expect(calls).toEqual([]);
  });

  it('reads a page without asking robots.txt, even when the file would disallow it (ADR-0061)', async () => {
    const { service, repo, calls } = world({
      'https://shop.example.eu/robots.txt': () => ({ status: 200, headers: {}, body: body('User-agent: *\nDisallow: /produto') }),
      [PAGE]: () => ok(productPage('24.90')),
    });
    const result = await service.addItem(HOUSE_A, PAGE);
    expect(result.status).not.toBe('rejected');
    expect(calls.some((u) => u.endsWith('/robots.txt'))).toBe(false);
    expect(repo.items.size).toBe(1);
  });

  it('rejects a page without product data and stores nothing', async () => {
    const { service, repo } = world({ [PAGE]: () => ok('<html><title>Em breve</title></html>') });
    await expect(service.addItem(HOUSE_A, PAGE)).resolves.toEqual({ status: 'rejected', reason: 'no-product-data' });
    expect(repo.items.size).toBe(0);
  });
});

describe('PriceTrackingService.addItem reasons and atomic first write', () => {
  it('says why there is no observation when the page has a price but no currency', async () => {
    const html =
      '<html><head><meta property="og:title" content="Sem moeda"><meta property="product:price:amount" content="10.00"></head><body></body></html>';
    const { service, repo } = world({ [PAGE]: () => ok(html) });
    const result = await service.addItem(HOUSE_A, PAGE);
    expect(result).toMatchObject({ status: 'created', item: { lastFailureReason: 'currency-not-found' } });
    expect(repo.observations).toHaveLength(0);
  });

  it('hands the first observation to the same write as the item', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const spy = vi.spyOn(repo, 'insertItem');
    await service.addItem(HOUSE_A, PAGE);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[1]).toMatchObject({ price: '24.9', currency: 'EUR' });
  });
});

describe('PriceTrackingService.refreshItem', () => {
  it('alerts once when the price first reaches the target', async () => {
    let price = '60.00';
    const { service, repo } = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await service.setTarget(HOUSE_A, added.item.id, '50.00', 'EUR');

    price = '49.90';
    const first = await service.refreshItem(HOUSE_A, added.item.id);
    expect(first).toMatchObject({ ok: true, alerted: true });
    price = '48.00';
    const second = await service.refreshItem(HOUSE_A, added.item.id);
    expect(second).toMatchObject({ ok: true, alerted: true });
    expect(repo.alerts.filter((a) => a.reason === 'TARGET_REACHED')).toHaveLength(1);
    expect(repo.observations).toHaveLength(3);
  });

  it('alerts with PRICE_DROP when a later observation is lower than the previous one', async () => {
    let price = '60.00';
    const { service, repo } = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');

    price = '55.00';
    const result = await service.refreshItem(HOUSE_A, added.item.id);
    expect(result).toMatchObject({ ok: true, alerted: true, price: '55' });
    expect(repo.alerts).toEqual([expect.objectContaining({ reason: 'PRICE_DROP', price: '55', currency: 'EUR', itemId: added.item.id })]);
  });

  it('does not raise a PRICE_DROP alert when the price stays the same or rises', async () => {
    let price = '60.00';
    const { service, repo } = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');

    await service.refreshItem(HOUSE_A, added.item.id);
    price = '61.00';
    const result = await service.refreshItem(HOUSE_A, added.item.id);
    expect(result).toMatchObject({ ok: true, alerted: false });
    expect(repo.alerts).toEqual([]);
  });

  it('alerts once when two refreshes of the same item run at the same time', async () => {
    let price = '60.00';
    const { service, repo, calls } = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await service.setTarget(HOUSE_A, added.item.id, '50.00', 'EUR');

    price = '49.90';
    const before = calls.length;
    const [a, b] = await Promise.all([service.refreshItem(HOUSE_A, added.item.id), service.refreshItem(HOUSE_A, added.item.id)]);
    expect(a).toMatchObject({ ok: true, alerted: true });
    expect(b).toEqual(a);
    expect(calls.slice(before).filter((u) => u === PAGE)).toHaveLength(1);
    expect(repo.alerts.filter((a) => a.reason === 'TARGET_REACHED')).toHaveLength(1);
  });

  it('keeps the last price and records the reason when a later check is refused', async () => {
    let refused = false;
    const { service, repo } = world({
      [PAGE]: () => (refused ? { status: 429, headers: {}, body: null } : ok(productPage('24.90'))),
    });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    refused = true;
    const result = await service.refreshItem(HOUSE_A, added.item.id);
    expect(result).toEqual({ ok: false, reason: 'rate-limited' });
    const stored = repo.items.get(added.item.id);
    expect(stored).toMatchObject({ lastPrice: '24.9', lastFailureReason: 'rate-limited' });
  });

  it('does not touch another household\u2019s item', async () => {
    const { service, repo, calls } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    const before = calls.length;
    await expect(service.refreshItem(HOUSE_B, added.item.id)).resolves.toBeNull();
    await expect(service.setTarget(HOUSE_B, added.item.id, '10.00', 'EUR')).resolves.toBeNull();
    expect(calls.length).toBe(before);
    expect(repo.items.get(added.item.id)?.targetPrice).toBeNull();
  });
});

describe('PriceTrackingService paused items', () => {
  // A read queued before the pause is still in the queue: it must not reach the shop.
  it('does not read a paused item, even when a job for it was already queued', async () => {
    const { service, repo, calls } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await service.setStatus(HOUSE_A, added.item.id, 'PAUSED');
    const before = calls.length;

    await expect(service.refreshItem(HOUSE_A, added.item.id)).resolves.toBeNull();

    expect(calls.length).toBe(before);
    expect(repo.observations).toHaveLength(1);
  });
});

describe('PriceTrackingService.setTarget and listItems', () => {
  it('rejects a target that is not a clear amount', async () => {
    const { service } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await expect(service.setTarget(HOUSE_A, added.item.id, '-5', 'EUR')).resolves.toEqual({ status: 'invalid', reason: 'target-price' });
    await expect(service.setTarget(HOUSE_A, added.item.id, '20,50', 'eur')).resolves.toEqual({
      status: 'invalid',
      reason: 'target-currency',
    });
  });

  it('lists only the household\u2019s own items', async () => {
    const other = 'https://loja-b.example.eu/p/9';
    const { service } = world({
      [PAGE]: () => ok(productPage('24.90')),
      'https://loja-b.example.eu/p/9': () => ok(productPage('9.00')),
    });
    await service.addItem(HOUSE_A, PAGE);
    await service.addItem(HOUSE_B, other);
    const listed = await service.listItems(HOUSE_A);
    expect(listed.map((i) => i.sourceUrl)).toEqual([PAGE]);
  });
});

describe('PriceTrackingService.listObservations', () => {
  it('returns the history of one of the household\u2019s items, oldest first', async () => {
    let price = '24.90';
    const { service, repo } = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    price = '19.90';
    await service.refreshItem(HOUSE_A, added.item.id);

    const history = await service.listObservations(HOUSE_A, added.item.id);
    expect(history?.map((o) => o.price)).toEqual(['24.9', '19.9']);
    expect(repo.observations).toHaveLength(2);
  });

  it('treats another household\u2019s item as not found', async () => {
    const { service } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await expect(service.listObservations(HOUSE_B, added.item.id)).resolves.toBeNull();
  });
});

const REPORT = { actorId: 'user-a', idempotencyKey: null };

describe('PriceTrackingService.recordObservation', () => {
  it('records a price reported by AI, marked with origin ai', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    const result = await service.recordObservation(HOUSE_A, added.item.id, { price: '89.90', currency: 'EUR' }, REPORT);
    expect(result).toMatchObject({
      status: 'recorded',
      observation: { price: '89.9', currency: 'EUR', origin: 'ai', availability: 'UNKNOWN' },
    });
    const history = await repo.listObservations(HOUSE_A, added.item.id);
    expect(history.map((o) => o.origin)).toEqual(['fetch', 'ai']);
  });

  it('updates the last price so the automatic check compares against it, and keeps the target', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await service.recordObservation(HOUSE_A, added.item.id, { price: '50.00', currency: 'EUR' }, REPORT);
    const item = await repo.findItem(HOUSE_A, added.item.id);
    expect(item?.lastPrice).toBe('50');
    expect(item?.targetPrice).toBeNull();
  });

  it('raises a price-drop alert for an AI price, as an automatic check would (regression, ADR-0062)', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await service.recordObservation(HOUSE_A, added.item.id, { price: '90.00', currency: 'EUR' }, REPORT);
    expect(repo.alerts.map((a) => a.reason)).toEqual(['PRICE_DROP']);
    expect(repo.alerts[0]).toMatchObject({ itemId: added.item.id, price: '90', currency: 'EUR' });
  });

  it('raises a target alert for an AI price that reaches the target, and keeps the target', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await service.setTarget(HOUSE_A, added.item.id, '60.00', 'EUR');
    await service.recordObservation(HOUSE_A, added.item.id, { price: '55.00', currency: 'EUR' }, REPORT);
    expect(repo.alerts.map((a) => a.reason).sort()).toEqual(['PRICE_DROP', 'TARGET_REACHED']);
    expect((await repo.findItem(HOUSE_A, added.item.id))?.targetPrice).toBe('60');
  });

  it('raises no alert for an AI price that is not lower, and still updates the last price', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await service.recordObservation(HOUSE_A, added.item.id, { price: '120.00', currency: 'EUR' }, REPORT);
    expect(repo.alerts).toHaveLength(0);
    expect((await repo.findItem(HOUSE_A, added.item.id))?.lastPrice).toBe('120');
  });

  it('raises the alert once for a repeated key', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    const context = { actorId: 'user-a', idempotencyKey: 'report-drop-1' };
    await service.recordObservation(HOUSE_A, added.item.id, { price: '90.00', currency: 'EUR' }, context);
    await service.recordObservation(HOUSE_A, added.item.id, { price: '90.00', currency: 'EUR' }, context);
    expect(repo.alerts).toHaveLength(1);
  });

  it('treats another household\u2019s item as not found', async () => {
    const { service } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await expect(service.recordObservation(HOUSE_B, added.item.id, { price: '50.00', currency: 'EUR' }, REPORT)).resolves.toEqual({
      status: 'not-found',
    });
  });

  it('rejects a price that is not a clear amount, and stores nothing', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await expect(service.recordObservation(HOUSE_A, added.item.id, { price: '20,50', currency: 'EUR' }, REPORT)).resolves.toEqual({
      status: 'invalid',
      reason: 'price',
    });
    expect(await repo.listObservations(HOUSE_A, added.item.id)).toHaveLength(1);
  });

  it('refuses a price of zero', async () => {
    const { service } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    await expect(service.recordObservation(HOUSE_A, added.item.id, { price: '0.00', currency: 'EUR' }, REPORT)).resolves.toEqual({
      status: 'invalid',
      reason: 'price',
    });
  });

  it('records once for a repeated key, and refuses the key with another price', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('100.00')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status === 'rejected') throw new Error('setup');
    const context = { actorId: 'user-a', idempotencyKey: 'report-0001' };
    const report = (price: string) => service.recordObservation(HOUSE_A, added.item.id, { price, currency: 'EUR' }, context);

    const first = await report('89.90');
    expect(await report('89.9')).toEqual(first);
    expect(await report('70.00')).toEqual({ status: 'key-reused' });
    expect(repo.observations.filter((o) => o.origin === 'ai')).toHaveLength(1);
  });
});

describe('PriceTrackingService alerts', () => {
  async function alertedWorld() {
    let price = '24.90';
    const made = world({ [PAGE]: () => ok(productPage(price)) });
    const added = await made.service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await made.service.setTarget(HOUSE_A, added.item.id, '20.00', 'EUR');
    price = '19.90';
    await made.service.refreshItem(HOUSE_A, added.item.id);
    return { ...made, itemId: added.item.id };
  }

  it('lists the household alerts newest first, unread at first', async () => {
    const { service, itemId } = await alertedWorld();
    const alerts = await service.listAlerts(HOUSE_A);
    expect(alerts).toHaveLength(2);
    expect(alerts.map((a) => a.reason).sort()).toEqual(['PRICE_DROP', 'TARGET_REACHED']);
    expect(alerts).toEqual(
      expect.arrayContaining([expect.objectContaining({ itemId, reason: 'TARGET_REACHED', price: '19.9', currency: 'EUR', readAt: null })]),
    );
  });

  it('marks an alert as read and keeps the first reading time when marked again', async () => {
    const { service, repo } = await alertedWorld();
    const alert = (await service.listAlerts(HOUSE_A))[0]!;
    const first = await service.markAlertRead(HOUSE_A, alert.id);
    expect(first?.readAt).toEqual(new Date('2026-12-24T08:00:00Z'));

    const later = new PriceTrackingService({
      repo,
      fetch: {
        resolve: () => Promise.reject(new Error('rede não esperada')),
        transport: () => Promise.reject(new Error('rede não esperada')),
      },
      now: () => new Date('2026-12-25T08:00:00Z'),
      newId: () => 'id-depois',
      queue: { enqueue: () => Promise.resolve('job-teste') },
    });
    const again = await later.markAlertRead(HOUSE_A, alert.id);
    expect(again?.readAt).toEqual(new Date('2026-12-24T08:00:00Z'));
  });

  it('treats another household\u2019s alert as not found, and does not list it', async () => {
    const { service } = await alertedWorld();
    const alert = (await service.listAlerts(HOUSE_A))[0]!;
    await expect(service.listAlerts(HOUSE_B)).resolves.toEqual([]);
    await expect(service.markAlertRead(HOUSE_B, alert.id)).resolves.toBeNull();
    const still = (await service.listAlerts(HOUSE_A))[0]!;
    expect(still.readAt).toBeNull();
  });

  it('answers null for an alert that does not exist', async () => {
    const { service } = await alertedWorld();
    await expect(service.markAlertRead(HOUSE_A, '00000000-0000-4000-8000-00000000ffff')).resolves.toBeNull();
  });
});

describe('PriceTrackingService.removeItem', () => {
  it('removes the household\u2019s item with its history and alerts', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await service.setTarget(HOUSE_A, added.item.id, '30.00', 'EUR');
    repo.alerts.push({
      id: 'alerta-1',
      householdId: HOUSE_A,
      itemId: added.item.id,
      reason: 'TARGET_REACHED',
      price: '24.90',
      currency: 'EUR',
      createdAt: new Date('2026-12-24T08:00:00Z'),
      readAt: null,
    });

    await expect(service.removeItem(HOUSE_A, added.item.id)).resolves.toBe(true);

    await expect(service.listItems(HOUSE_A)).resolves.toEqual([]);
    expect(repo.observations.filter((o) => o.itemId === added.item.id)).toEqual([]);
    expect(repo.alerts.filter((a) => a.itemId === added.item.id)).toEqual([]);
  });

  it('does not remove another household\u2019s item, and answers false', async () => {
    const { service, repo } = world({ [PAGE]: () => ok(productPage('24.90')) });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');

    await expect(service.removeItem(HOUSE_B, added.item.id)).resolves.toBe(false);

    expect(repo.items.has(added.item.id)).toBe(true);
    expect(repo.observations.length).toBeGreaterThan(0);
  });

  it('answers false for an item that does not exist', async () => {
    const { service } = world({});
    await expect(service.removeItem(HOUSE_A, 'inexistente')).resolves.toBe(false);
  });
});

describe('PriceTrackingService.refreshItem with the per-store limit', () => {
  it('reads nothing when the store was read less than a minute ago and says when to retry', async () => {
    const { service, repo, calls } = world({ [PAGE]: () => ok(productPage('24.90')) }, new StoreThrottle());
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    await service.refreshItem(HOUSE_A, added.item.id);
    const reads = calls.length;

    const result = await service.refreshItem(HOUSE_A, added.item.id);

    expect(result).toEqual({ ok: false, reason: 'deferred', retryAt: new Date('2026-12-24T08:01:00Z') });
    expect(calls).toHaveLength(reads);
    const stored = await repo.findItem(HOUSE_A, added.item.id);
    expect(stored).toMatchObject({ lastFailureReason: 'deferred', lastPrice: '24.9' });
  });
});

describe('PriceTrackingService.refreshItem with the per-store state (ADR-0053 §4-5, §11)', () => {
  const challenge = (): RawResponse => ({ status: 403, headers: { 'cf-mitigated': 'challenge' }, body: null });

  it('stops reading a store after an access challenge and records the reason and date', async () => {
    let challenged = false;
    const { service, repo, calls } = world({
      [PAGE]: () => (challenged ? challenge() : ok(productPage('24.90'))),
    });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    challenged = true;
    await service.refreshItem(HOUSE_A, added.item.id);
    const reads = calls.length;

    const next = await service.refreshItem(HOUSE_A, added.item.id);

    expect(next).toEqual({ ok: false, reason: 'blocked' });
    expect(calls).toHaveLength(reads);
    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toEqual({
      status: 'limitado',
      reason: 'access-challenge',
      since: new Date('2026-12-24T08:00:00Z'),
    });
  });

  it('keeps the store active after a rate limit, which is transient', async () => {
    let limited = false;
    const { service, repo } = world({
      [PAGE]: () => (limited ? { status: 429, headers: {}, body: null } : ok(productPage('24.90'))),
    });
    const added = await service.addItem(HOUSE_A, PAGE);
    if (added.status !== 'created') throw new Error('esperado criado');
    limited = true;
    await service.refreshItem(HOUSE_A, added.item.id);

    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toBeNull();
  });

  it('does not let one household\u2019s limited store block another household', async () => {
    let challenged = false;
    const { service, repo, calls } = world({
      [PAGE]: () => (challenged ? challenge() : ok(productPage('24.90'))),
    });
    const a = await service.addItem(HOUSE_A, PAGE);
    const b = await service.addItem(HOUSE_B, PAGE);
    if (a.status !== 'created' || b.status !== 'created') throw new Error('esperado criado');
    challenged = true;
    await service.refreshItem(HOUSE_A, a.item.id);
    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).not.toBeNull();
    challenged = false;
    const reads = calls.length;

    const result = await service.refreshItem(HOUSE_B, b.item.id);

    expect(result).toMatchObject({ ok: true });
    expect(calls).toHaveLength(reads + 1);
    expect(await repo.findStoreState(HOUSE_B, 'shop.example.eu')).toBeNull();
  });
});

describe('PriceTrackingService.retryStore (ADR-0053 §12)', () => {
  const OTHER = 'https://www.shop.example.eu/produto/2';
  const ELSEWHERE = 'https://outra.example.eu/produto/3';

  async function limitedStore(answers: { refuse: boolean }) {
    const page = () => (answers.refuse ? { status: 403, headers: {}, body: null } : ok(productPage('24.90')));
    const w = world({ [PAGE]: page, [OTHER]: page, [ELSEWHERE]: () => ok(productPage('5.00')) });
    const queued: Array<{ householdId: string; itemId: string }> = [];
    const service = new PriceTrackingService({
      repo: w.repo,
      fetch: {
        resolve: () => Promise.resolve(['93.184.216.34']),
        transport: (url) => {
          w.calls.push(url);
          return Promise.resolve(url === ELSEWHERE ? ok(productPage('5.00')) : page());
        },
      },
      now: () => new Date('2026-12-29T08:00:00Z'),
      newId: () => `r-${queued.length}`,
      queue: {
        enqueue: ({ householdId, payload }) => {
          queued.push({ householdId, itemId: (payload as { itemId: string }).itemId });
          return Promise.resolve('job');
        },
      },
    });
    const ids: string[] = [];
    for (const url of [PAGE, OTHER, ELSEWHERE]) {
      const added = await w.service.addItem(HOUSE_A, url);
      if (added.status !== 'created') throw new Error('esperado criado');
      ids.push(added.item.id);
    }
    answers.refuse = true;
    await service.refreshItem(HOUSE_A, ids[0]!);
    await service.refreshItem(HOUSE_A, ids[1]!);
    return { service, repo: w.repo, calls: w.calls, queued, ids: ids as [string, string, string] };
  }

  it('queues the items the store stopped, the chosen one first, and the next read works again', async () => {
    const answers = { refuse: false };
    const { service, repo, queued, ids } = await limitedStore(answers);
    answers.refuse = false;

    const result = await service.retryStore(HOUSE_A, ids[1]);

    expect(result).toMatchObject({ status: 'queued', item: { id: ids[1], lastFailureReason: 'pending' } });
    expect(queued.map((q) => q.itemId)).toEqual([ids[1], ids[0]]);
    expect(await repo.findItem(HOUSE_A, ids[2])).toMatchObject({ lastFailureReason: null });
    await expect(service.refreshItem(HOUSE_A, ids[1])).resolves.toMatchObject({ ok: true });
  });

  it('limits the store again when it still refuses, and the other items request nothing', async () => {
    const { service, repo, calls, ids } = await limitedStore({ refuse: false });
    await service.retryStore(HOUSE_A, ids[0]);
    const before = calls.length;

    await service.refreshItem(HOUSE_A, ids[0]);
    await service.refreshItem(HOUSE_A, ids[1]);

    expect(calls).toHaveLength(before + 1);
    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toMatchObject({ status: 'limitado' });
  });

  it('queues nothing on a repeated request, for a store that was never limited, or for a paused item', async () => {
    const { service, queued, ids } = await limitedStore({ refuse: false });
    await service.setStatus(HOUSE_A, ids[1], 'PAUSED');
    await expect(service.retryStore(HOUSE_A, ids[1])).resolves.toEqual({ status: 'paused' });
    await service.retryStore(HOUSE_A, ids[0]);
    expect(queued.map((q) => q.itemId)).toEqual([ids[0]]);

    await expect(service.retryStore(HOUSE_A, ids[0])).resolves.toEqual({ status: 'not-limited' });
    await expect(service.retryStore(HOUSE_A, ids[2])).resolves.toEqual({ status: 'not-limited' });
    expect(queued).toHaveLength(1);
  });

  it('never lifts a disabled store', async () => {
    const { service, repo, queued, ids } = await limitedStore({ refuse: false });
    await repo.saveStoreState(HOUSE_A, 'shop.example.eu', { status: 'desativado', reason: 'access-denied', since: null });

    await expect(service.retryStore(HOUSE_A, ids[0])).resolves.toEqual({ status: 'not-limited' });
    expect(queued).toHaveLength(0);
  });

  it('answers nothing to another household and keeps the limit', async () => {
    const { service, repo, queued, ids } = await limitedStore({ refuse: false });

    await expect(service.retryStore(HOUSE_B, ids[0])).resolves.toBeNull();
    expect(queued).toHaveLength(0);
    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toMatchObject({ status: 'limitado' });
  });
});
