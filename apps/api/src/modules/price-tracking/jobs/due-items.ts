export type DueCandidate = { id: string; lastCheckedAt: Date | null; status: 'ACTIVE' | 'PAUSED' };

/**
 * Items that are active and were last checked at least `minIntervalMs` ago, oldest first.
 * Items never checked come first. Paused items are never returned.
 */
export function dueItemIds(items: DueCandidate[], now: Date, minIntervalMs: number, limit = 50): string[] {
  const cutoff = now.getTime() - minIntervalMs;
  return items
    .filter((i) => i.status === 'ACTIVE' && (i.lastCheckedAt === null || i.lastCheckedAt.getTime() <= cutoff))
    .sort((a, b) => (a.lastCheckedAt?.getTime() ?? -Infinity) - (b.lastCheckedAt?.getTime() ?? -Infinity))
    .slice(0, limit)
    .map((i) => i.id);
}
