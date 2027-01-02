import { isAlertKind, type AlertDraft } from './alert-source';

/** What is stored for one application in one household. */
export interface StoredAlert {
  id: string;
  key: string;
  kind: string;
  userId: string | null;
  params: Record<string, string>;
  link: string;
  closedAt: Date | null;
}

export interface AlertPlan {
  create: Array<AlertDraft & { openedAt: Date }>;
  /** Open alerts whose text changed, and alerts that came back (`reopened`). */
  update: Array<{
    id: string;
    kind: string;
    userId: string | null;
    params: Record<string, string>;
    link: string;
    reopened: boolean;
    openedAt?: Date;
  }>;
  /** Open alerts that are no longer true. */
  close: string[];
  /** Reads of reopened alerts: a reopened alert is new for everyone. */
  clearReads: string[];
}

/** The width of the `key` column. */
export const ALERT_KEY_MAX = 300;

/** Carries only which field is wrong: the values may be private. */
export class InvalidAlertDraftError extends Error {
  constructor(readonly field: 'kind' | 'link' | 'key') {
    super(`invalid alert draft: ${field}`);
    this.name = 'InvalidAlertDraftError';
  }
}

/** Same value whatever the order of the keys. */
export function stableJson(value: Record<string, string>): string {
  return JSON.stringify(
    Object.keys(value)
      .sort()
      .map((k) => [k, value[k]]),
  );
}

/**
 * Compares what the sources say is true now with what is stored, and says what to change.
 * Pure: no database, no clock (the caller passes `now`). A key that appears twice in one collection
 * keeps its first draft. A stored alert that the sources do not mention is closed.
 */
export function planReconciliation(stored: StoredAlert[], drafts: AlertDraft[], now: Date): AlertPlan {
  // A source that hands over something the web cannot show or follow is a broken source: the whole
  // collection is refused, so nothing is created and nothing is closed on its word.
  for (const draft of drafts) {
    if (!isAlertKind(draft.kind)) throw new InvalidAlertDraftError('kind');
    if (!draft.link.startsWith('/') || draft.link.startsWith('//')) throw new InvalidAlertDraftError('link');
    if (draft.key.length === 0 || draft.key.length > ALERT_KEY_MAX) throw new InvalidAlertDraftError('key');
  }

  const wanted = new Map<string, AlertDraft>();
  for (const draft of drafts) if (!wanted.has(draft.key)) wanted.set(draft.key, draft);

  const plan: AlertPlan = { create: [], update: [], close: [], clearReads: [] };
  const known = new Set<string>();

  for (const row of stored) {
    known.add(row.key);
    const draft = wanted.get(row.key);
    if (!draft) {
      if (row.closedAt === null) plan.close.push(row.id);
      continue;
    }
    const userId = draft.userId ?? null;
    const changed =
      row.kind !== draft.kind || row.userId !== userId || row.link !== draft.link || stableJson(row.params) !== stableJson(draft.params);

    if (row.closedAt === null) {
      if (changed) plan.update.push({ id: row.id, kind: draft.kind, userId, params: draft.params, link: draft.link, reopened: false });
      continue;
    }
    // Closed, and true again: it opens anew, and nobody has read this occurrence.
    const openedAt = draft.occurredAt ?? now;
    plan.update.push({ id: row.id, kind: draft.kind, userId, params: draft.params, link: draft.link, reopened: true, openedAt });
    plan.clearReads.push(row.id);
  }

  for (const [key, draft] of wanted) {
    if (known.has(key)) continue;
    plan.create.push({ ...draft, userId: draft.userId ?? undefined, openedAt: draft.occurredAt ?? now });
  }
  return plan;
}
