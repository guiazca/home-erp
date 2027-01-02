import { summarizeDevice } from '../auth/session-device';
import type { AlertDraft } from './alert-source';

/** Account events that tell the person something changed in their account. */
const PASSWORD_ACTIONS = ['password.changed', 'password.reset'] as const;
const AI_ACCESS_ACTIONS = ['api_token.issued', 'oauth.granted'] as const;
export const SECURITY_ACTIONS: readonly string[] = [...PASSWORD_ACTIONS, ...AI_ACCESS_ACTIONS];
/** How long a recent event stays in the list. */
export const SECURITY_ALERT_DAYS = 7;

export interface SecurityEventRow {
  id: string;
  action: string;
  /** Whose account it is about. */
  userId: string;
  occurredAt: Date;
}
/** One browser text one person has signed in with, and when it was first used. */
export interface KnownAgentRow {
  userId: string;
  userAgent: string;
  firstAt: Date;
}
/** A browser session that is still open. */
export interface LiveSessionRow {
  userId: string;
  userAgent: string;
}
export interface GaveUpJobRow {
  kind: string;
  createdAt: Date;
}

/**
 * What tells one device from another: the browser and the system, as the sessions list of the profile shows them.
 * The whole browser text changes with every browser update, which would make every update a new device.
 * Two devices with the same browser and system are therefore one; the text itself is never stored in an alert.
 */
export function deviceOf(userAgent: string): string {
  const { browser, os } = summarizeDevice(userAgent);
  return `${browser}-${os}`;
}

/**
 * Alerts that are true now, from the account and the background tasks:
 * - a password change or reset, and access given to an AI (API token, OAuth grant), only to the person whose account it is;
 * - a sign-in from a device this person had not used before, only to that person. True while the device was first
 *   used in the window and still has an open session, so ending that session closes the alert. The device an
 *   account starts with is not new, and signing out and in again on a known device is not either;
 * - a background task that gave up, for the household: one alert per kind of task, however many gave up.
 * Nothing here says where or how; the details stay in the audit trail.
 */
export function platformAlertDrafts(input: {
  events: readonly SecurityEventRow[];
  agents: readonly KnownAgentRow[];
  live: readonly LiveSessionRow[];
  jobs: readonly GaveUpJobRow[];
  since: Date;
}): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const e of input.events) {
    const kind = (PASSWORD_ACTIONS as readonly string[]).includes(e.action)
      ? 'SECURITY_PASSWORD'
      : (AI_ACCESS_ACTIONS as readonly string[]).includes(e.action)
        ? 'SECURITY_AI_ACCESS'
        : null;
    if (!kind) continue;
    drafts.push({ key: `security:${e.id}`, kind, params: {}, link: '/perfil', occurredAt: e.occurredAt, userId: e.userId });
  }

  // When each person first used each device, and when the account was first used at all.
  const firstUse = new Map<string, Map<string, Date>>();
  for (const a of input.agents) {
    const devices = firstUse.get(a.userId) ?? new Map<string, Date>();
    const device = deviceOf(a.userAgent);
    const known = devices.get(device);
    if (!known || a.firstAt < known) devices.set(device, a.firstAt);
    firstUse.set(a.userId, devices);
  }
  const open = new Set(input.live.map((s) => `${s.userId}\u0000${deviceOf(s.userAgent)}`));
  for (const [userId, devices] of firstUse) {
    const start = Math.min(...[...devices.values()].map((d) => d.getTime()));
    for (const [device, firstAt] of devices) {
      if (firstAt < input.since || firstAt.getTime() === start) continue;
      if (!open.has(`${userId}\u0000${device}`)) continue;
      drafts.push({ key: `device:${userId}:${device}`, kind: 'NEW_DEVICE', params: {}, link: '/perfil', occurredAt: firstAt, userId });
    }
  }

  const latest = new Map<string, Date>();
  for (const j of input.jobs) {
    const known = latest.get(j.kind);
    if (!known || j.createdAt > known) latest.set(j.kind, j.createdAt);
  }
  for (const [kind, createdAt] of latest) {
    drafts.push({ key: `job:${kind}`, kind: 'JOB_GAVE_UP', params: { name: kind }, link: '/', occurredAt: createdAt });
  }
  return drafts;
}
