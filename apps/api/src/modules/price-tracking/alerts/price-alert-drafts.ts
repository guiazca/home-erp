import type { AlertDraft } from '../../../platform/alerts/alert-source';

/** A price alert is shown for this many days after the reading that caused it. */
export const PRICE_ALERT_DAYS = 7;
const DAY_MS = 86_400_000;

export interface PriceAlertRow {
  id: string;
  itemId: string;
  reason: 'TARGET_REACHED' | 'PRICE_DROP';
  price: string;
  currency: string;
  createdAt: Date;
  name: string | null;
  sourceUrl: string;
}

/** The product's name, or the host of its address when it has no name. */
export function productLabel(row: Pick<PriceAlertRow, 'name' | 'sourceUrl'>): string {
  if (row.name) return row.name;
  try {
    return new URL(row.sourceUrl).host;
  } catch {
    return '';
  }
}

/**
 * Price alerts that are true now: not read yet, and at most a week old. One per product: the newest reading
 * wins, and within the same reading a target reached beats a drop. A read alert leaves the list, because the
 * platform closes any alert whose source no longer reports it.
 */
export function priceAlertDrafts(rows: readonly PriceAlertRow[], now: Date): AlertDraft[] {
  const since = now.getTime() - PRICE_ALERT_DAYS * DAY_MS;
  const newest = new Map<string, PriceAlertRow>();
  const ordered = rows
    .filter((r) => r.createdAt.getTime() >= since)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.reason === b.reason ? 0 : a.reason === 'TARGET_REACHED' ? -1 : 1));
  for (const row of ordered) if (!newest.has(row.itemId)) newest.set(row.itemId, row);

  return [...newest.values()].map((row) => ({
    key: `price:${row.id}`,
    kind: row.reason === 'TARGET_REACHED' ? 'PRICE_TARGET' : 'PRICE_DROP',
    params: { name: productLabel(row), amount: row.price, currency: row.currency },
    link: '/acompanhamento-precos',
  }));
}
