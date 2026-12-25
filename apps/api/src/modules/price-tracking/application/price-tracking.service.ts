import { Decimal } from 'decimal.js';
import {
  checkRobots,
  decideTargetAlert,
  extractProduct,
  type FetchDeps,
  type FetchFailureReason,
  RobotsCache,
  normalizePrice,
  safeFetch,
  validateTargetUrl,
} from '../extraction';
import type { NewObservation, PriceTrackingRepository, TrackedItem } from './ports';

export type ServiceDeps = {
  repo: PriceTrackingRepository;
  fetch: FetchDeps;
  robots: RobotsCache;
  now: () => Date;
  newId: () => string;
};

export type AddResult =
  | { status: 'created' | 'existing'; item: TrackedItem }
  | {
      status: 'rejected';
      reason:
        | 'invalid'
        | 'scheme'
        | 'credentials'
        | 'port'
        | 'host'
        | 'disallowed'
        | 'robots-unavailable'
        | 'no-product-data'
        | FetchFailureReason;
    };

export type RefreshResult = { ok: true; alerted: boolean; price: string } | { ok: false; reason: string };

export type TargetResult = { status: 'updated'; item: TrackedItem } | { status: 'invalid'; reason: 'target-price' | 'target-currency' };

const STORE_KEY = 'structured-data';
const CURRENCY = /^[A-Z]{3}$/;

/**
 * Use cases of the price tracker. Every operation takes the household and reads or writes
 * only that household's rows. A row from another household is treated as not found.
 */
export class PriceTrackingService {
  constructor(private readonly deps: ServiceDeps) {}

  listItems(householdId: string): Promise<TrackedItem[]> {
    return this.deps.repo.listItems(householdId);
  }

  async addItem(householdId: string, rawUrl: string): Promise<AddResult> {
    const check = validateTargetUrl(rawUrl);
    if (!check.ok) return { status: 'rejected', reason: check.reason };
    const sourceUrl = check.url;

    const existing = await this.deps.repo.findItemBySourceUrl(householdId, sourceUrl);
    if (existing) return { status: 'existing', item: existing };

    const verdict = await checkRobots(sourceUrl, this.deps.fetch, this.deps.robots);
    if (!verdict.allowed) return { status: 'rejected', reason: verdict.reason };

    const page = await safeFetch(sourceUrl, this.deps.fetch);
    if (!page.ok) return { status: 'rejected', reason: page.reason };

    const data = extractProduct(page.text);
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
      lastFailureReason: data.price ? null : 'price-not-found',
      createdAt: now,
    };
    await this.deps.repo.insertItem(item);
    if (data.price && data.currency) {
      await this.deps.repo.insertObservation({
        id: this.deps.newId(),
        householdId,
        itemId: item.id,
        price: data.price,
        currency: data.currency,
        availability: data.availability,
        checkedAt: now,
      });
    }
    return { status: 'created', item };
  }

  /** Returns null when the item does not exist for this household. */
  async refreshItem(householdId: string, itemId: string): Promise<RefreshResult | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;
    const now = this.deps.now();

    const fail = async (reason: string): Promise<RefreshResult> => {
      await this.deps.repo.updateItem(householdId, itemId, { lastCheckedAt: now, lastFailureReason: reason });
      return { ok: false, reason };
    };

    const verdict = await checkRobots(item.sourceUrl, this.deps.fetch, this.deps.robots);
    if (!verdict.allowed) return fail(verdict.reason);

    const page = await safeFetch(item.sourceUrl, this.deps.fetch);
    if (!page.ok) return fail(page.reason);

    const data = extractProduct(page.text);
    if (!data || !data.price || !data.currency) return fail('price-not-found');

    const decision = decideTargetAlert({
      targetPrice: item.targetPrice,
      targetCurrency: item.targetCurrency,
      previousPrice: item.lastPrice,
      previousCurrency: item.currency,
      currentPrice: data.price,
      currentCurrency: data.currency,
    });

    await this.deps.repo.insertObservation({
      id: this.deps.newId(),
      householdId,
      itemId,
      price: data.price,
      currency: data.currency,
      availability: data.availability,
      checkedAt: now,
    });
    if (decision.alert) {
      await this.deps.repo.insertAlert({
        id: this.deps.newId(),
        householdId,
        itemId,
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
    return { ok: true, alerted: decision.alert, price: data.price };
  }

  /** Null when the item does not exist for this household. */
  async listObservations(householdId: string, itemId: string): Promise<NewObservation[] | null> {
    const item = await this.deps.repo.findItem(householdId, itemId);
    if (!item) return null;
    return this.deps.repo.listObservations(householdId, itemId);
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
}
