export type DueCandidate = { id: string; lastCheckedAt: Date | null; status: 'ACTIVE' | 'PAUSED' };

// Never checked sorts first. The comparator compares instead of subtracting, because
// -Infinity - -Infinity is NaN and two never-checked items would then compare as unordered.
function compareLastChecked(a: DueCandidate, b: DueCandidate): number {
  const ka = a.lastCheckedAt === null ? Number.NEGATIVE_INFINITY : a.lastCheckedAt.getTime();
  const kb = b.lastCheckedAt === null ? Number.NEGATIVE_INFINITY : b.lastCheckedAt.getTime();
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/**
 * Items that are active and were last checked at least `minIntervalMs` ago, oldest first.
 * Items never checked come first. Paused items are never returned.
 */
export function dueItemIds(items: DueCandidate[], now: Date, minIntervalMs: number, limit = 50): string[] {
  const cutoff = now.getTime() - minIntervalMs;
  return items
    .filter((i) => i.status === 'ACTIVE' && (i.lastCheckedAt === null || i.lastCheckedAt.getTime() <= cutoff))
    .sort(compareLastChecked)
    .slice(0, limit)
    .map((i) => i.id);
}
