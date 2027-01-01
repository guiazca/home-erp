/** How close a warranty is to its end, counted in civil days from today. */
export type WarrantyStatus = 'ACTIVE' | 'ENDING' | 'ENDED';

/** A warranty that ends within this many days, today included, is ENDING. */
export const ENDING_WINDOW_DAYS = 60;

const DAY_MS = 86_400_000;

/**
 * Status on `today`. Both dates are civil dates (UTC midnight), so the difference in whole
 * days is exact. The day a warranty ends it still counts, so that day is ENDING, not ENDED.
 */
export function warrantyStatus(endDate: Date, today: Date): WarrantyStatus {
  const daysLeft = Math.trunc((endDate.getTime() - today.getTime()) / DAY_MS);
  if (daysLeft < 0) return 'ENDED';
  if (daysLeft <= ENDING_WINDOW_DAYS) return 'ENDING';
  return 'ACTIVE';
}
