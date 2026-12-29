import { DeferJob } from '../../../platform/jobs/drain-queue';

/** Job kind and payload are defined in application/price-tracking.service.ts (FETCH_ITEM_JOB). */
export type FetchItemJob = { householdId: string; payload: unknown };

export type FetchItemOutcome = 'done' | 'missing';

/**
 * Runs the first read of a pending item by reusing the refresh use case, which fills the
 * name, currency and price and records the first observation. A malformed payload throws,
 * so the queue retries it and then marks it dead instead of guessing an item.
 */
export async function runFetchItemJob(
  job: FetchItemJob,
  refresh: (householdId: string, itemId: string) => Promise<unknown>,
): Promise<FetchItemOutcome> {
  const itemId = readItemId(job.payload);
  if (itemId === null) throw new Error('invalid payload: missing item id');
  const result = await refresh(job.householdId, itemId);
  if (result === null) return 'missing';
  const retryAt = deferredUntil(result);
  if (retryAt) throw new DeferJob(retryAt);
  return 'done';
}

function deferredUntil(result: unknown): Date | null {
  if (typeof result !== 'object' || result === null) return null;
  const { reason, retryAt } = result as { reason?: unknown; retryAt?: unknown };
  return reason === 'deferred' && retryAt instanceof Date ? retryAt : null;
}

function readItemId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const itemId = (payload as { itemId?: unknown }).itemId;
  return typeof itemId === 'string' && itemId.length > 0 ? itemId : null;
}
