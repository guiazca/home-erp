/**
 * Reconciliation helper: given the candidate ledger movements that look like
 * an imported record (same account, same amount, nearby date), pick the one
 * to propose as "link to existing" instead of "create".
 * Pure function; the decision to link is always taken by a human.
 */

export interface LedgerCandidate {
  transactionId: string;
  date: Date;
}

export interface LinkCandidate {
  transactionId: string;
  daysApart: number;
  /** True when more than one candidate ties for the closest date. */
  ambiguous: boolean;
}

const DAY_MS = 86_400_000;

export function pickLinkCandidate(
  recordDate: Date,
  candidates: LedgerCandidate[],
  maxDays = 2,
): LinkCandidate | null {
  const scored = candidates
    .map((c) => ({
      transactionId: c.transactionId,
      daysApart: Math.floor((Math.abs(c.date.getTime() - recordDate.getTime()) + DAY_MS / 2) / DAY_MS),
    }))
    .filter((c) => c.daysApart <= maxDays)
    .sort((a, b) => a.daysApart - b.daysApart || a.transactionId.localeCompare(b.transactionId));

  const best = scored[0];
  if (!best) return null;
  const ties = scored.filter((c) => c.daysApart === best.daysApart).length;
  return { ...best, ambiguous: ties > 1 };
}
