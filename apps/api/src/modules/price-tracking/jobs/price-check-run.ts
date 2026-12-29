import type { DrainSummary } from '../../../platform/jobs/drain-queue';

export type PriceCheckRunDeps = {
  /** Households that have at least one tracked item. Ids only. */
  householdIds(): Promise<string[]>;
  /** Queues the due checks of one household and returns how many it queued. */
  enqueueDue(householdId: string): Promise<number>;
  /** Runs at most one bounded batch of queued jobs. */
  drain(): Promise<DrainSummary>;
  /** True while a restore or another maintenance block is on. Work stops at once. */
  paused(): boolean;
};

export type PriceCheckRunResult = {
  queued: number;
  drained: DrainSummary;
  /** Households whose queueing threw. The reason is not kept: it may hold a product URL. */
  householdErrors: number;
};

/**
 * One scheduled pass: queue the due checks household by household, then drain one batch.
 * A failing household does not stop the others. Maintenance is checked before each step,
 * so a restore that starts mid-run stops the work (QA-001 BKP-008).
 */
export async function runPriceChecks(deps: PriceCheckRunDeps): Promise<PriceCheckRunResult> {
  const result: PriceCheckRunResult = { queued: 0, drained: { done: 0, failed: 0 }, householdErrors: 0 };
  for (const householdId of await deps.householdIds()) {
    if (deps.paused()) return result;
    try {
      result.queued += await deps.enqueueDue(householdId);
    } catch {
      result.householdErrors += 1;
    }
  }
  if (deps.paused()) return result;
  result.drained = await deps.drain();
  return result;
}
