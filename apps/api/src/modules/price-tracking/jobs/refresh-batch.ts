export type RefreshRef = { householdId: string; itemId: string };

export type RefreshBatchSummary = {
  /** The refresh ran and returned a result (a success or a recorded failure). */
  refreshed: number;
  /** The item was not found for its household. */
  missing: number;
  /** The refresh threw. The batch goes on with the other items. */
  failed: number;
};

export type RefreshBatchDeps = {
  refresh: (householdId: string, itemId: string) => Promise<unknown>;
};

/**
 * Runs the periodic refresh for a batch of items with a fixed number of workers.
 * Each reference keeps its own household; a failure on one item never stops the others.
 */
export async function refreshBatch(refs: RefreshRef[], deps: RefreshBatchDeps, concurrency: number): Promise<RefreshBatchSummary> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('concurrency must be at least 1');
  }

  const summary: RefreshBatchSummary = { refreshed: 0, missing: 0, failed: 0 };
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < refs.length) {
      const ref = refs[next];
      if (ref === undefined) return;
      next += 1;
      try {
        const result = await deps.refresh(ref.householdId, ref.itemId);
        if (result === null) summary.missing += 1;
        else summary.refreshed += 1;
      } catch {
        summary.failed += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, refs.length) }, () => worker()));
  return summary;
}
