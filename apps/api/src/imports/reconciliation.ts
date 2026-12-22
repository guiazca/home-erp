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

export function pickLinkCandidate(recordDate: Date, candidates: LedgerCandidate[], maxDays = 2): LinkCandidate | null {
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

/**
 * Proposes each movement to one line at most: two equal lines must never be
 * offered the same movement. The closest dates are served first, then the order
 * of the file, so the proposal does not depend on who asks first.
 */
export function assignLinkCandidates(
  lines: Array<{ recordId: string; lineNumber: number; date: Date; candidates: LedgerCandidate[] }>,
  maxDays = 2,
): Map<string, LinkCandidate> {
  const assigned = new Map<string, LinkCandidate>();
  const taken = new Set<string>();
  let pending = lines;
  while (pending.length > 0) {
    const offers = pending
      .flatMap((line) => {
        const best = pickLinkCandidate(
          line.date,
          line.candidates.filter((c) => !taken.has(c.transactionId)),
          maxDays,
        );
        return best ? [{ line, best }] : [];
      })
      .sort((a, b) => a.best.daysApart - b.best.daysApart || a.line.lineNumber - b.line.lineNumber);
    // Every offer at the closest distance whose movement is still free is taken at once.
    const closest = offers[0]?.best.daysApart;
    if (closest === undefined) break;
    for (const { line, best } of offers) {
      if (best.daysApart !== closest || taken.has(best.transactionId)) continue;
      taken.add(best.transactionId);
      assigned.set(line.recordId, best);
    }
    pending = offers.map((o) => o.line).filter((l) => !assigned.has(l.recordId));
  }
  return assigned;
}
