import type { AlertDraft } from './alert-source';

/** Account events that tell the person something changed in their account. */
const PASSWORD_ACTIONS = ['password.changed', 'password.reset'] as const;
const AI_ACCESS_ACTIONS = ['api_token.issued', 'oauth.granted'] as const;
/** How long a recent event stays in the list. */
export const SECURITY_ALERT_DAYS = 7;

export interface SecurityEventRow {
  id: string;
  action: string;
  actorId: string;
  occurredAt: Date;
}
export interface NewSessionRow {
  id: string;
  userId: string;
  userAgent: string;
  createdAt: Date;
}
export interface GaveUpJobRow {
  id: string;
  kind: string;
}

/** The pair that identifies a device for one person. The agent text itself is never shown. */
export function deviceKey(userId: string, userAgent: string): string {
  return `${userId}\u0000${userAgent}`;
}

/**
 * Alerts that are true now, from the account and the background tasks:
 * - a password change or reset, and access given to an AI (API token, OAuth grant), only to the person who did it;
 * - a sign-in from a device this person has not used before, for the household's members, only the first session of
 *   each device in the window (a revoked one does not count, so signing it out closes the alert);
 * - a background task that gave up, for the household. Only its kind is shown.
 * Nothing here says where or how; that is the list's job, and the details stay in the audit trail.
 */
export function platformAlertDrafts(input: {
  events: readonly SecurityEventRow[];
  sessions: readonly NewSessionRow[];
  seenBefore: ReadonlySet<string>;
  jobs: readonly GaveUpJobRow[];
}): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const e of input.events) {
    const kind = (PASSWORD_ACTIONS as readonly string[]).includes(e.action)
      ? 'SECURITY_PASSWORD'
      : (AI_ACCESS_ACTIONS as readonly string[]).includes(e.action)
        ? 'SECURITY_AI_ACCESS'
        : null;
    if (!kind) continue;
    drafts.push({ key: `security:${e.id}`, kind, params: {}, link: '/', occurredAt: e.occurredAt, userId: e.actorId });
  }

  const first = new Map<string, NewSessionRow>();
  for (const s of [...input.sessions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const k = deviceKey(s.userId, s.userAgent);
    if (input.seenBefore.has(k) || first.has(k)) continue;
    first.set(k, s);
  }
  for (const s of first.values()) {
    drafts.push({ key: `device:${s.id}`, kind: 'NEW_DEVICE', params: {}, link: '/', occurredAt: s.createdAt, userId: s.userId });
  }

  for (const j of input.jobs) {
    drafts.push({ key: `job:${j.id}`, kind: 'JOB_GAVE_UP', params: { name: j.kind }, link: '/' });
  }
  return drafts;
}
