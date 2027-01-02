import type { AlertDraft } from '../../../platform/alerts/alert-source';

/** A failed download stays in the list for this many days, so that a short absence does not hide it. */
export const VIDEO_FAILED_DAYS = 7;
const DAY_MS = 86_400_000;

export interface FailedVideoRow {
  id: string;
  title: string | null;
  sourceUrl: string;
  updatedAt: Date;
}

/**
 * The title, or the site of the address when the video has no title. Never the whole address.
 * A job only gets its title when the download ends well, so a failed one is nearly always named by its site.
 */
export function videoLabel(row: Pick<FailedVideoRow, 'title' | 'sourceUrl'>): string {
  if (row.title) return row.title;
  try {
    return new URL(row.sourceUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Downloads that gave up on their last attempt, recently. Only the household sees them, not who asked. */
export function videoFailedDrafts(rows: readonly FailedVideoRow[], now: Date): AlertDraft[] {
  const since = now.getTime() - VIDEO_FAILED_DAYS * DAY_MS;
  return rows
    .filter((r) => r.updatedAt.getTime() >= since)
    .map((r) => ({
      key: `video:${r.id}:failed`,
      kind: 'VIDEO_FAILED',
      params: { name: videoLabel(r) },
      link: '/videos',
      occurredAt: r.updatedAt,
    }));
}
