import type { AlertDraft } from '../../../platform/alerts/alert-source';

export interface MailReconnectRow {
  id: string;
  label: string;
  /** The titular's user, or null when the titular no longer belongs to the household. */
  titularUserId: string | null;
}

/**
 * A connected account whose last read stopped because the authorization is gone. Only its titular is told:
 * the one who connects, renews or disconnects it (ADR-0055). The reason is stored by the mail module; the text is not.
 */
export function mailReconnectDrafts(rows: readonly MailReconnectRow[]): AlertDraft[] {
  return rows
    .filter((r) => r.titularUserId !== null)
    .map((r) => ({
      key: `mail:${r.id}:reconnect`,
      kind: 'MAIL_RECONNECT',
      params: { name: r.label },
      link: '/correio',
      userId: r.titularUserId ?? undefined,
    }));
}
