import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { InMemoryPriceTrackingRepository } from './application/in-memory-repository';
import { PriceTrackingService } from './application/price-tracking.service';
import type { TrackedItem } from './application/ports';
import { AddItemDto, PriceTrackingController, RecordObservationDto, SetStatusDto, SetTargetDto } from './price-tracking.controller';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const AUTH = { userId: 'user-a' } as AuthenticatedContext;
const OWNER = { userId: 'user-a', role: 'OWNER' } as AuthenticatedContext;
const MEMBER = { userId: 'user-b', role: 'MEMBER' } as AuthenticatedContext;
const ITEM_A = '0190b0a0-0000-7000-8000-0000000000a1';

function item(overrides: Partial<TrackedItem> = {}): TrackedItem {
  return {
    id: ITEM_A,
    householdId: HOUSE_A,
    sourceUrl: 'https://shop.example.eu/produto/1',
    storeKey: 'structured-data',
    name: 'Auscultador',
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '24.9',
    availability: 'IN_STOCK',
    targetPrice: null,
    targetCurrency: null,
    lastCheckedAt: new Date('2026-12-24T08:00:00Z'),
    lastFailureReason: null,
    status: 'ACTIVE',
    createdAt: new Date('2026-12-23T08:00:00Z'),
    ...overrides,
  };
}

function setup() {
  const repo = new InMemoryPriceTrackingRepository();
  const service = new PriceTrackingService({
    repo,
    // The fetch is never reached by these routes; a call would fail the test loudly.
    fetch: {
      resolve: () => Promise.reject(new Error('rede não esperada')),
      transport: () => Promise.reject(new Error('rede não esperada')),
    },
    now: () => new Date('2026-12-24T09:00:00Z'),
    newId: () => 'id-novo',
    queue: { enqueue: () => Promise.resolve('job-novo') },
  });
  return { repo, controller: new PriceTrackingController(service) };
}

describe('PriceTrackingController', () => {
  it('lists the household items without exposing the household id', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    await repo.insertItem(item({ id: 'outro', householdId: HOUSE_B, sourceUrl: 'https://outra.example.eu/p' }));

    const listed = await controller.list(HOUSE_A);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id: ITEM_A, name: 'Auscultador', lastPrice: '24.9', currency: 'EUR' });
    expect(listed.items[0]).not.toHaveProperty('householdId');
  });

  it('returns the price history of an item of the household', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    await repo.insertObservation({
      id: 'obs-1',
      householdId: HOUSE_A,
      itemId: ITEM_A,
      price: '24.9',
      currency: 'EUR',
      availability: 'IN_STOCK',
      checkedAt: new Date('2026-12-24T08:00:00Z'),
      origin: 'fetch',
    });

    const history = await controller.observations(HOUSE_A, ITEM_A);
    expect(history.observations).toEqual([
      { id: 'obs-1', price: '24.9', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-24T08:00:00.000Z', origin: 'fetch' },
    ]);
  });

  it('answers not found for another household\u2019s item, with no hint that it exists', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    await expect(controller.observations(HOUSE_B, ITEM_A)).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.setTarget(HOUSE_B, ITEM_A, { targetPrice: '20.00', targetCurrency: 'EUR' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('sets and clears the target price of the household\u2019s item', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());

    const set = await controller.setTarget(HOUSE_A, ITEM_A, { targetPrice: '20.00', targetCurrency: 'EUR' });
    expect(set.item).toMatchObject({ targetPrice: '20', targetCurrency: 'EUR' });

    const cleared = await controller.setTarget(HOUSE_A, ITEM_A, { targetPrice: null, targetCurrency: null } satisfies SetTargetDto);
    expect(cleared.item).toMatchObject({ targetPrice: null, targetCurrency: null });
  });
});

describe('PriceTrackingController.recordObservation', () => {
  it('records an AI price, marked as ai, and returns it without the household id', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    const body = Object.assign(new RecordObservationDto(), { price: '19.90', currency: 'EUR' });

    const result = await controller.recordObservation(HOUSE_A, AUTH, ITEM_A, body);
    expect(result.observation).toMatchObject({ id: 'id-novo', price: '19.9', currency: 'EUR', origin: 'ai' });
    expect(result.observation).not.toHaveProperty('householdId');
  });

  it('answers not found for another household\u2019s item', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    const body = Object.assign(new RecordObservationDto(), { price: '19.90', currency: 'EUR' });
    await expect(controller.recordObservation(HOUSE_B, AUTH, ITEM_A, body)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses an ambiguous price with a message code', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    const body = Object.assign(new RecordObservationDto(), { price: '19,90', currency: 'EUR' });
    await expect(controller.recordObservation(HOUSE_A, AUTH, ITEM_A, body)).rejects.toMatchObject({
      response: { messageCode: 'PRICE_TRACKING_PRICE_INVALID' },
    });
  });
});

describe('PriceTrackingController.requestItem', () => {
  it('accepts a URL, stores it as pending and answers 202 with the item, without the household id', async () => {
    const { controller } = setup();
    const body = Object.assign(new AddItemDto(), { url: 'https://shop.example.eu/produto/9' });

    const result = await controller.requestItem(HOUSE_A, body);

    expect(result).toMatchObject({
      status: 'queued',
      item: { id: 'id-novo', sourceUrl: 'https://shop.example.eu/produto/9', lastFailureReason: 'pending' },
    });
    expect(result.item).not.toHaveProperty('householdId');
  });

  it('refuses a URL that is not allowed, with a message code and the reason', async () => {
    const { controller } = setup();
    const body = Object.assign(new AddItemDto(), { url: 'http://192.168.0.10/produto' });
    await expect(controller.requestItem(HOUSE_A, body)).rejects.toMatchObject({
      response: { messageCode: 'PRICE_TRACKING_URL_INVALID', reason: 'host' },
    });
  });
});

describe('PriceTrackingController alerts', () => {
  it('lists the household alerts and marks one as read, without exposing the household id', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());
    await repo.insertAlert({
      id: 'alerta-a',
      householdId: HOUSE_A,
      itemId: ITEM_A,
      reason: 'TARGET_REACHED',
      price: '19.90',
      currency: 'EUR',
      createdAt: new Date('2026-12-24T08:00:00Z'),
    });

    const listed = await controller.listAlerts(HOUSE_A);
    expect(listed.alerts).toEqual([
      {
        id: 'alerta-a',
        itemId: ITEM_A,
        reason: 'TARGET_REACHED',
        price: '19.90',
        currency: 'EUR',
        createdAt: '2026-12-24T08:00:00.000Z',
        readAt: null,
      },
    ]);
    expect(listed.alerts[0]).not.toHaveProperty('householdId');

    const marked = await controller.markAlertRead(HOUSE_A, 'alerta-a');
    expect(marked.alert.readAt).toBe('2026-12-24T09:00:00.000Z');
  });

  it('answers not found for another household\u2019s alert', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item({ id: 'outro', householdId: HOUSE_B, sourceUrl: 'https://outra.example.eu/p' }));
    await repo.insertAlert({
      id: 'alerta-b',
      householdId: HOUSE_B,
      itemId: 'outro',
      reason: 'TARGET_REACHED',
      price: '19.90',
      currency: 'EUR',
      createdAt: new Date('2026-12-24T08:00:00Z'),
    });
    await expect(controller.markAlertRead(HOUSE_A, 'alerta-b')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PriceTrackingController.setStatus', () => {
  it('pauses and resumes an item of the household, and the view shows its status', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item({ status: 'ACTIVE' }));

    const paused = await controller.setStatus(HOUSE_A, ITEM_A, { status: 'PAUSED' } satisfies SetStatusDto);
    expect(paused.item).toMatchObject({ id: ITEM_A, status: 'PAUSED' });
    expect(paused.item).not.toHaveProperty('householdId');
    expect((await repo.findItem(HOUSE_A, ITEM_A))?.status).toBe('PAUSED');

    const resumed = await controller.setStatus(HOUSE_A, ITEM_A, { status: 'ACTIVE' } satisfies SetStatusDto);
    expect(resumed.item).toMatchObject({ status: 'ACTIVE' });
    expect((await repo.findItem(HOUSE_A, ITEM_A))?.status).toBe('ACTIVE');
  });

  it('answers not found for another household, and leaves its item untouched', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item({ status: 'ACTIVE' }));

    await expect(controller.setStatus(HOUSE_B, ITEM_A, { status: 'PAUSED' } satisfies SetStatusDto)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((await repo.findItem(HOUSE_A, ITEM_A))?.status).toBe('ACTIVE');
  });

  it('lists the status of every item, so a paused item is visible to its household', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item({ status: 'PAUSED' }));
    const listed = await controller.list(HOUSE_A);
    expect(listed.items[0]).toMatchObject({ id: ITEM_A, status: 'PAUSED' });
  });
});

describe('PriceTrackingController.removeItem', () => {
  it('removes an item of the household and answers nothing to show', async () => {
    const { repo, controller } = setup();
    repo.items.set(ITEM_A, item());

    await expect(controller.remove(HOUSE_A, OWNER, ITEM_A)).resolves.toBeUndefined();

    expect(repo.items.has(ITEM_A)).toBe(false);
  });

  it('answers not found for another household\u2019s item, and keeps it', async () => {
    const { repo, controller } = setup();
    repo.items.set(ITEM_A, item());

    await expect(controller.remove(HOUSE_B, OWNER, ITEM_A)).rejects.toBeInstanceOf(NotFoundException);

    expect(repo.items.has(ITEM_A)).toBe(true);
  });

  it('refuses a member: the price history is removed by the household owner only (ADR-0053)', async () => {
    const { repo, controller } = setup();
    repo.items.set(ITEM_A, item());

    await expect(controller.remove(HOUSE_A, MEMBER, ITEM_A)).rejects.toMatchObject({
      response: { messageCode: 'PRICE_TRACKING_REMOVE_OWNER_ONLY' },
      status: 403,
    });

    expect(repo.items.has(ITEM_A)).toBe(true);
  });
});

describe('PriceTrackingController.retryStore', () => {
  const LIMITED = { status: 'limitado', reason: 'access-denied', since: null } as const;

  it('lifts the limit of the household and shows the item as pending', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item({ lastFailureReason: 'blocked' }));
    await repo.saveStoreState(HOUSE_A, 'shop.example.eu', LIMITED);

    const { item: view } = await controller.retryStore(HOUSE_A, ITEM_A);

    expect(view).toMatchObject({ id: ITEM_A, lastFailureReason: 'pending' });
    expect(view).not.toHaveProperty('householdId');
  });

  it('answers not found for another household and conflict when there is nothing to retry', async () => {
    const { repo, controller } = setup();
    await repo.insertItem(item());

    await expect(controller.retryStore(HOUSE_B, ITEM_A)).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.retryStore(HOUSE_A, ITEM_A)).rejects.toMatchObject({ status: 409 });
  });
});
