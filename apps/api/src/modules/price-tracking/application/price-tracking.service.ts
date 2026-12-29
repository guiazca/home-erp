import { Decimal } from 'decimal.js';
import {
  canReadStore,
  decidePriceDrop,
  decideTargetAlert,
  extractProduct,
  impedimentFor,
  nextStoreState,
  STORE_ACTIVE,
  storeIdFor,
  storeStateAfterRetry,
  type FetchDeps,
  type FetchFailureReason,
  normalizePrice,
  safeFetch,
  validateTargetUrl,
} from '../extraction';
import { dueItemIds } from '../jobs/due-items';
import type { StoreThrottle } from '../jobs/store-throttle';
import { idempotentWrite } from '../../../shared/idempotent-write';
import type {
  AlertReason,
  AlertRecord,
  NewObservation,
  PriceTrackingRepository,
  ReportContext,
  TrackedItem,
  TrackedItemStatus,
} from './ports';

/**
 * Alerts a new price raises for an item, in the order the checks run: a target reached first,
 * then a drop. The automatic check and an AI-reported price use the same rule (ADR-0062).
 */
function alertReasonsFor(item: TrackedItem, current: { price: string; currency: string }): AlertReason[] {
  const reasons: AlertReason[] = [];
  const target = decideTargetAlert({
    targetPrice: item.targetPrice,
    targetCurrency: item.targetCurrency,
    previousPrice: item.lastPrice,
    previousCurrency: item.currency,
    currentPrice: current.price,
    currentCurrency: current.currency,
  });
  if (target.alert) reasons.push(target.reason);
  const drop = decidePriceDrop({
    previousPrice: item.lastPrice,
    previousCurrency: item.currency,
    currentPrice: current.price,
    currentCurrency: current.currency,
  });
  if (drop.alert) reasons.push(drop.reason);
  return reasons;
}

/** Background work queue. The PostgreSQL adapter (platform/jobs) implements it. */
export type FetchQueue = {
  enqueue(input: { householdId: string; kind: string; payload: unknown; runAfter: Date }): Promise<string>;
};

export type ServiceDeps = {
  repo: PriceTrackingRepository;
  fetch: FetchDeps;
  /** Per-store frequency limit. Without it every due read goes ahead. */
  throttle?: StoreThrottle;
  now: () => Date;
  newId: () => string;
  queue: FetchQueue;
};

/** Job kind for the first read of a new item. Its payload is `{ itemId }`. */
export const FETCH_ITEM_JOB = 'price-tracking.fetch-item';
/** Stored as the failure reason until the first read finishes. */
const PENDING_REASON = 'pending';

export type UrlRejection = Extract<ReturnType<typeof validateTargetUrl>, { ok: false }>['reason'];

export type RequestResult =
  { status: 'queued'; item: TrackedItem } | { status: 'existing'; item: TrackedItem } | { status: 'rejected'; reason: UrlRejection };

export type AddResult =
  | { status: 'created' | 'existing'; item: TrackedItem }
  | {
      status: 'rejected';
      reason: 'invalid' | 'scheme' | 'credentials' | 'port' | 'host' | 'no-product-data' | FetchFailureReason;
    };

export type RefreshFailureReason = FetchFailureReason | 'price-not-found' | 'currency-not-found';

export type RefreshResult =
  | { ok: true; alerted: boolean; price: string }
  | { ok: false; reason: RefreshFailureReason }
  /** The store was read too recently: nothing was requested. */
  | { ok: false; reason: 'deferred'; retryAt: Date };

/** Reasons an access control leaves on an item, directly or because its store is limited. */
const isStoreRefusal = (reason: string | null): boolean => reason === 'blocked' || reason === 'challenge';

function missingPriceReason(data: { price: string | null; currency: string | null }): 'price-not-found' | 'currency-not-found' | null {
  if (!data.price) return 'price-not-found';
  if (!data.currency) return 'currency-not-found';
  return null;
}

export type StatusResult = { status: 'updated'; item: TrackedItem };

export type RetryStoreResult = { status: 'queued'; item: TrackedItem } | { status: 'not-limited' } | { status: 'paused' };

export type TargetResult = { status: 'updated'; item: TrackedItem } | { status: 'invalid'; reason: 'target-price' | 'target-currency' };

const STORE_KEY = 'structured-data';
const CURRENCY = /^[A-Z]{3}$/;
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

export type ObservationResult =
  | { status: 'recorded'; observation: NewObservation }
  | { status: 'not-found' }
  | { status: 'key-reused' }
  | { status: 'invalid'; reason: 'price' | 'currency' };

/**
 * Use cases of the price tracker. Every operation takes the household and reads or writes
 * only that household's rows. A row from another household is treated as not found.
 */
export class PriceTrackingService {
  // One refresh per item at a time in this process: a manual refresh and the scheduled one,
  // or a double click, share the running result instead of each deciding on the same last price.
  private readonly inFlight = new Map<string, Promise<RefreshResult | null>>();

  constructor(private readonly deps: ServiceDeps) {}

  listItems(householdId: string): Promise<TrackedItem[]> {
    return this.deps.repo.listItems(householdId);
  }

  /**
   * Queues a read for every active item of the household not checked within `minIntervalMs`,
   * never-checked first, at most `limit` per run. Only this household's items are considered.
   * Delivery is at least once: an item still waiting in the queue can be queued again on the
   * next run, and the refresh records one more observation each time it runs.
   */
  async enqueueDueChecks(householdId: string, minIntervalMs: number, limit: number): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be at least 1');
    const now = this.deps.now();
    const candidates = await this.deps.repo.listCheckCandidates(householdId);
    const ids = dueItemIds(candidates, now, minIntervalMs, limit);
    for (const itemId of ids) {
      await this.deps.queue.enqueue({ householdId, kind: FETCH_ITEM_JOB, payload: { itemId }, runAfter: now });
    }
    return ids.length;
  }

  /**
   * Registers a URL for tracking without reading the page: the first read runs in a job,
   * so a slow or hostile store never holds the HTTP request (ADR-0053 §8). A URL that is
   * already pending gets no second job, so a double submit stores one first observation.
   */
  async requestItem(householdId: string, rawUrl: string): Promise<RequestResult> {
    const check = validateTargetUrl(rawUrl);
    if (!check.ok) return { status: 'rejected', reason: check.reason };

    const existing = await this.deps.repo.findItemBySourceUrl(householdId, check.url);
    if (existing) return { status: 'existing', item: existing };

    const now = this.deps.now();
    const item: TrackedItem = {
      id: this.deps.newId(),
      householdId,
      sourceUrl: check.url,
      storeKey: STORE_KEY,
      name: null,
      imageUrl: null,
      currency: null,
      lastPrice: null,
      availability: 'UNKNOWN',
      targetPrice: null,
      targetCurrency: null,
      lastCheckedAt: null,
      lastFailureReason: PENDING_REASON,
      status: 'ACTIVE',
      createdAt: now,
    };
    await this.deps.repo.insertItem(item);
    await this.deps.queue.enqueue({ householdId, kind: FETCH_ITEM_JOB, payload: { itemId: item.id }, runAfter: now });
    return { status: 'queued', item };
  }

  async addItem(householdId: string, rawUrl: string): Promise<AddResult> {
    const check = validateTargetUrl(rawUrl);
    if (!check.ok) return { status: 'rejected', reason: check.reason };
    const sourceUrl = check.url;

    const existing = await this.deps.repo.findItemBySourceUrl(householdId, sourceUrl);
    if (existing) return { status: 'existing', item: existing };

    const page = await safeFetch(sourceUrl, this.deps.fetch);
    if (!page.ok) return { status: 'rejected', reason: page.reason };

    const data = extractProduct(page.text, page.url);
    if (!data) return { status: 'rejected', reason: 'no-product-data' };

    const now = this.deps.now();
    const item: TrackedItem = {
      id: this.deps.newId(),
      householdId,
      sourceUrl,
      storeKey: STORE_KEY,
      name: data.name,
      imageUrl: data.imageUrl,
      currency: data.currency,
      lastPrice: data.price,
      availability: data.availability,
      targetPrice: null,
      targetCurrency: null,
      lastCheckedAt: now,
      // A price without a currency is stored as the item but not as an observation: say why (L03-11).
      lastFailureReason: missingPriceReason(data),
      status: 'ACTIVE',
      createdAt: now,
    };
    const firstObservation =
      data.price && data.currency
        ? {
            id: this.deps.newId(),
            householdId,
            itemId: item.id,
            price: data.price,
            currency: data.currency,
            availability: data.availability,
            checkedAt: now,
            origin: 'fetch' as const,
          }
        : undefined;
    // The item and its first observation are one write, so a crash cannot leave one without the other (L03-12).
    await this.deps.repo.insertItem(item, firstObservation);
    return { status: 'created', item };
  }

  /**
   * Records a price reported by an AI client (ADR-0056, changed by ADR-0062). The price goes
   * into the history and becomes the item's last price, and it raises the same alerts an
   * automatic check would. The target is not changed, and the automatic check schedule
   * (last checked time) is not moved. A repeated report with the same key returns the first
   * one, so a lost answer never leaves two entries or two alerts.
   */
  async recordObservation(
    householdId: string,
    itemId: string,
    report: { price: string; currency: string },
    context: ReportContext,
  ): Promise<ObservationResult> {
    const price = MONEY.test(report.price) ? normalizePrice(report.price) : null;
    if (price === null || new Decimal(price).lte(0)) return { status: 'invalid', reason: 'price' };
    if (!CURRENCY.test(report.currency)) return { status: 'invalid', reason: 'currency' };
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return { status: 'not-found' };

    const { idempotencyKey } = context;
    return idempotentWrite<ObservationResult>(
      async () => {
        const earlier = idempotencyKey ? await this.deps.repo.findObservationByKey(householdId, idempotencyKey) : null;
        if (!earlier) return null;
        const same = earlier.itemId === itemId && earlier.currency === report.currency && new Decimal(earlier.price).eq(price);
        return same ? { status: 'recorded', observation: earlier } : { status: 'key-reused' };
      },
      async () => {
        const checkedAt = this.deps.now();
        const observation: NewObservation = {
          id: this.deps.newId(),
          householdId,
          itemId,
          price,
          currency: report.currency,
          // A price was found, but nobody checked the stock: it is not inferred from the last visit.
          availability: 'UNKNOWN',
          checkedAt,
          origin: 'ai',
        };
        const alerts = alertReasonsFor(item, { price, currency: report.currency }).map((reason) => ({
          id: this.deps.newId(),
          householdId,
          itemId,
          reason,
          price,
          currency: report.currency,
          createdAt: checkedAt,
        }));
        await this.deps.repo.insertReportedObservation(observation, context, {
          patch: { lastPrice: price, currency: report.currency },
          alerts,
        });
        return { status: 'recorded', observation };
      },
    );
  }

  /** Returns null when the item does not exist for this household, or is paused: nothing is read. */
  refreshItem(householdId: string, itemId: string): Promise<RefreshResult | null> {
    const key = `${householdId}:${itemId}`;
    const running = this.inFlight.get(key);
    if (running) return running;
    const run = this.runRefresh(householdId, itemId).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, run);
    return run;
  }

  private async runRefresh(householdId: string, itemId: string): Promise<RefreshResult | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    // Checked here too: a job queued before the pause must not reach the shop.
    if (!item || item.status === 'PAUSED') return null;
    const now = this.deps.now();

    const fail = async (reason: RefreshFailureReason): Promise<RefreshResult> => {
      await this.deps.repo.updateItem(householdId, itemId, { lastCheckedAt: now, lastFailureReason: reason });
      return { ok: false, reason };
    };

    // A store that an access control stopped is not read again (ADR-0053 §11). Nothing is requested.
    const storeId = storeIdFor(item.sourceUrl);
    const storeState = storeId ? ((await this.deps.repo.findStoreState(householdId, storeId)) ?? STORE_ACTIVE) : STORE_ACTIVE;
    if (storeId && !canReadStore(storeState)) return fail('blocked');

    const slot = this.deps.throttle?.tryAcquire(item.sourceUrl, now);
    if (slot && !slot.ok) {
      // Not a check: lastCheckedAt stays, so the item remains due.
      await this.deps.repo.updateItem(householdId, itemId, { lastFailureReason: 'deferred' });
      return { ok: false, reason: 'deferred', retryAt: slot.retryAt };
    }

    const page = await safeFetch(item.sourceUrl, this.deps.fetch);
    if (!page.ok) {
      // Only an access control changes the store state; a rate limit or a timeout is transient.
      const next = storeId ? nextStoreState(storeState, impedimentFor(page.reason), now) : storeState;
      if (storeId && next !== storeState) await this.deps.repo.saveStoreState(householdId, storeId, next);
      return fail(page.reason);
    }

    const data = extractProduct(page.text, page.url);
    if (!data) return fail('price-not-found');
    if (!data.price) return fail('price-not-found');
    if (!data.currency) return fail('currency-not-found');

    const reasons = alertReasonsFor(item, { price: data.price, currency: data.currency });

    await this.deps.repo.insertObservation({
      id: this.deps.newId(),
      householdId,
      itemId,
      price: data.price,
      currency: data.currency,
      availability: data.availability,
      checkedAt: now,
      origin: 'fetch',
    });
    for (const reason of reasons) {
      await this.deps.repo.insertAlert({
        id: this.deps.newId(),
        householdId,
        itemId,
        reason,
        price: data.price,
        currency: data.currency,
        createdAt: now,
      });
    }
    await this.deps.repo.updateItem(householdId, itemId, {
      name: data.name ?? item.name,
      imageUrl: data.imageUrl ?? item.imageUrl,
      currency: data.currency,
      lastPrice: data.price,
      availability: data.availability,
      lastCheckedAt: now,
      lastFailureReason: null,
    });
    return { ok: true, alerted: reasons.length > 0, price: data.price };
  }

  /** Null when the item does not exist for this household. */
  async listObservations(householdId: string, itemId: string): Promise<NewObservation[] | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;
    return this.deps.repo.listObservations(householdId, itemId);
  }

  /** The household's alerts, newest first. */
  listAlerts(householdId: string): Promise<AlertRecord[]> {
    return this.deps.repo.listAlerts(householdId);
  }

  /** Marks an alert as read. Null when the household does not own it. A second call keeps the first reading time. */
  async markAlertRead(householdId: string, alertId: string): Promise<AlertRecord | null> {
    const owned = await this.deps.repo.markAlertRead(householdId, alertId, this.deps.now());
    if (!owned) return null;
    const alert = (await this.deps.repo.listAlerts(householdId)).find((a) => a.id === alertId);
    return alert ?? null;
  }

  /** Null when the item does not exist for this household. Pass nulls to clear the target. */
  async setTarget(
    householdId: string,
    itemId: string,
    targetPrice: string | null,
    targetCurrency: string | null,
  ): Promise<TargetResult | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;

    if (targetPrice === null && targetCurrency === null) {
      await this.deps.repo.updateItem(householdId, itemId, { targetPrice: null, targetCurrency: null });
      return { status: 'updated', item: { ...item, targetPrice: null, targetCurrency: null } };
    }
    const price = targetPrice === null ? null : normalizePrice(targetPrice);
    if (price === null || new Decimal(price).lte(0)) return { status: 'invalid', reason: 'target-price' };
    if (targetCurrency === null || !CURRENCY.test(targetCurrency)) return { status: 'invalid', reason: 'target-currency' };

    await this.deps.repo.updateItem(householdId, itemId, { targetPrice: price, targetCurrency });
    return { status: 'updated', item: { ...item, targetPrice: price, targetCurrency } };
  }

  /** False when the item does not exist for this household. Removing it also removes its history and alerts. */
  async removeItem(householdId: string, itemId: string): Promise<boolean> {
    return this.deps.repo.deleteItem(householdId, itemId);
  }

  /**
   * A person asks to read a limited store again (ADR-0053 §11, amendment of 29/12/2026). The limit
   * is lifted and every active item it stopped is queued; if the store refuses again, the first
   * read limits it again and the others request nothing. A repeated call finds no limit and queues nothing.
   */
  async retryStore(householdId: string, itemId: string): Promise<RetryStoreResult | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;
    if (item.status === 'PAUSED') return { status: 'paused' };
    const storeId = storeIdFor(item.sourceUrl);
    const current = storeId ? await this.deps.repo.findStoreState(householdId, storeId) : null;
    const next = current ? storeStateAfterRetry(current) : null;
    if (!storeId || !next || next === current) return { status: 'not-limited' };

    await this.deps.repo.saveStoreState(householdId, storeId, next);
    const stopped = (await this.deps.repo.listItems(householdId)).filter(
      (i) => i.status === 'ACTIVE' && storeIdFor(i.sourceUrl) === storeId && (i.id === itemId || isStoreRefusal(i.lastFailureReason)),
    );
    // The chosen item goes first: its read decides whether the store still refuses.
    stopped.sort((a, b) => Number(b.id === itemId) - Number(a.id === itemId));
    for (const { id } of stopped) {
      await this.deps.repo.updateItem(householdId, id, { lastFailureReason: PENDING_REASON });
      await this.deps.queue.enqueue({ householdId, kind: FETCH_ITEM_JOB, payload: { itemId: id }, runAfter: this.deps.now() });
    }
    return { status: 'queued', item: { ...item, lastFailureReason: PENDING_REASON } };
  }

  /** Null when the item does not exist for this household. Pausing keeps the history and the target. */
  async setStatus(householdId: string, itemId: string, status: TrackedItemStatus): Promise<StatusResult | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;
    await this.deps.repo.updateItem(householdId, itemId, { status });
    return { status: 'updated', item: { ...item, status } };
  }
}
