import { describe, expect, it } from 'vitest';
import { InMemoryPriceTrackingRepository } from './in-memory-repository';
import { FETCH_ITEM_JOB, PriceTrackingService, type FetchQueue } from './price-tracking.service';
import { RobotsCache } from '../extraction';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const URL_PRODUTO = 'https://shop.example.eu/produto/1';
const NOW = new Date('2026-12-26T09:00:00Z');

class RecordingQueue implements FetchQueue {
  readonly jobs: Array<{ householdId: string; kind: string; payload: unknown; runAfter: Date }> = [];
  enqueue(input: { householdId: string; kind: string; payload: unknown; runAfter: Date }): Promise<string> {
    this.jobs.push(input);
    return Promise.resolve(`job-${this.jobs.length}`);
  }
}

function setup() {
  const repo = new InMemoryPriceTrackingRepository();
  const queue = new RecordingQueue();
  let seq = 0;
  const service = new PriceTrackingService({
    repo,
    // The request path must never reach the network: any call fails the test loudly.
    fetch: {
      resolve: () => Promise.reject(new Error('rede não esperada')),
      transport: () => Promise.reject(new Error('rede não esperada')),
    },
    robots: new RobotsCache(),
    now: () => NOW,
    newId: () => `id-${++seq}`,
    queue,
  });
  return { repo, queue, service };
}

describe('PriceTrackingService.requestItem', () => {
  it('stores a pending item without reading the page, and queues its first fetch', async () => {
    const { repo, queue, service } = setup();

    const result = await service.requestItem(HOUSE_A, URL_PRODUTO);

    expect(result.status).toBe('queued');
    if (result.status !== 'queued') return;
    expect(result.item).toMatchObject({
      householdId: HOUSE_A,
      sourceUrl: URL_PRODUTO,
      name: null,
      lastPrice: null,
      currency: null,
      lastCheckedAt: null,
      lastFailureReason: 'pending',
    });
    expect(await repo.findItem(HOUSE_A, result.item.id)).not.toBeNull();
    expect(queue.jobs).toEqual([{ householdId: HOUSE_A, kind: FETCH_ITEM_JOB, payload: { itemId: result.item.id }, runAfter: NOW }]);
  });

  it('rejects an unsafe URL before storing anything or queueing work', async () => {
    const { repo, queue, service } = setup();

    const result = await service.requestItem(HOUSE_A, 'http://127.0.0.1/produto');

    expect(result).toEqual({ status: 'rejected', reason: 'host' });
    expect(await repo.listItems(HOUSE_A)).toHaveLength(0);
    expect(queue.jobs).toHaveLength(0);
  });

  it('returns the existing item for the same URL without queueing a second fetch once it is fetched', async () => {
    const { repo, queue, service } = setup();
    const first = await service.requestItem(HOUSE_A, URL_PRODUTO);
    if (first.status !== 'queued') throw new Error('esperava pedido em fila');
    // The worker finished the first fetch: the item has a check time and no failure reason.
    await repo.updateItem(HOUSE_A, first.item.id, { lastCheckedAt: NOW, lastFailureReason: null, name: 'Auscultador' });
    queue.jobs.length = 0;

    const again = await service.requestItem(HOUSE_A, URL_PRODUTO);

    expect(again.status).toBe('existing');
    expect(queue.jobs).toHaveLength(0);
  });

  it('does not queue a second fetch for an item that is already pending, so a double submit stores one history', async () => {
    const { queue, service, repo } = setup();
    await repo.insertItem({
      id: 'pendente',
      householdId: HOUSE_A,
      sourceUrl: URL_PRODUTO,
      storeKey: 'structured-data',
      name: null,
      imageUrl: null,
      currency: null,
      lastPrice: null,
      availability: 'UNKNOWN',
      targetPrice: null,
      targetCurrency: null,
      lastCheckedAt: null,
      lastFailureReason: 'pending',
      status: 'ACTIVE',
      createdAt: NOW,
    });

    const result = await service.requestItem(HOUSE_A, URL_PRODUTO);

    expect(result.status).toBe('existing');
    expect(queue.jobs).toHaveLength(0);
  });

  it('keeps households apart: the same URL is a separate item for another household', async () => {
    const { queue, service } = setup();
    const a = await service.requestItem(HOUSE_A, URL_PRODUTO);
    const b = await service.requestItem(HOUSE_B, URL_PRODUTO);

    expect(a.status).toBe('queued');
    expect(b.status).toBe('queued');
    if (a.status !== 'queued' || b.status !== 'queued') return;
    expect(a.item.id).not.toBe(b.item.id);
    expect(queue.jobs.map((j) => j.householdId)).toEqual([HOUSE_A, HOUSE_B]);
  });
});
