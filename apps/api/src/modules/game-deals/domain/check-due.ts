/**
 * Frequency rule for supplier checks.
 *
 * Pure function only: no I/O, no timers, no Prisma types. A supplier may be
 * checked again only after its minimum interval has elapsed since the last
 * check, so a store is never polled more often than its declared limit.
 */

export interface SupplierCheckState {
  supplierKey: string;
  /** Moment of the last completed check, or null when never checked. */
  lastCheckedAt: Date | null;
  /** Minimum time between two checks of this supplier, in milliseconds. */
  minIntervalMs: number;
}

export interface SupplierCheckDue {
  supplierKey: string;
  /** Earliest moment the supplier may be checked. Equals `now` when it is due already. */
  dueAt: Date;
}

export interface CheckDueOptions {
  /** When true, suppliers not yet due are also returned, with the moment they become due. */
  includeNotDue?: boolean;
}

/**
 * Returns the suppliers that may be checked at `now`, in input order.
 * A supplier never checked is due immediately.
 */
export function checkDueSuppliers(states: readonly SupplierCheckState[], now: Date, options: CheckDueOptions = {}): SupplierCheckDue[] {
  const result: SupplierCheckDue[] = [];

  for (const state of states) {
    if (!Number.isFinite(state.minIntervalMs) || state.minIntervalMs <= 0) {
      throw new RangeError(`minIntervalMs must be a positive number for ${state.supplierKey}, got ${state.minIntervalMs}`);
    }

    if (state.lastCheckedAt === null) {
      result.push({ supplierKey: state.supplierKey, dueAt: now });
      continue;
    }

    const dueAtMs = state.lastCheckedAt.getTime() + state.minIntervalMs;
    if (dueAtMs <= now.getTime()) {
      result.push({ supplierKey: state.supplierKey, dueAt: now });
    } else if (options.includeNotDue) {
      result.push({ supplierKey: state.supplierKey, dueAt: new Date(dueAtMs) });
    }
  }

  return result;
}
