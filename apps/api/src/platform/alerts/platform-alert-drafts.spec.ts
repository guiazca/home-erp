import { describe, expect, it } from 'vitest';
import { platformAlertDrafts } from './platform-alert-drafts';

const at = new Date('2027-01-09T08:00:00Z');
const since = new Date('2027-01-03T00:00:00Z');
const long = new Date('2026-11-01T10:00:00Z');
const CHROME_WINDOWS = (v: number) =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const none = { events: [], agents: [], live: [], jobs: [], since };

describe('platformAlertDrafts', () => {
  it('turns password and AI-access events into alerts for the person of the account, and ignores other actions', () => {
    const drafts = platformAlertDrafts({
      ...none,
      events: [
        { id: 'e1', action: 'password.changed', userId: 'u1', occurredAt: at },
        { id: 'e2', action: 'api_token.issued', userId: 'u2', occurredAt: at },
        { id: 'e3', action: 'transfer.paired', userId: 'u1', occurredAt: at },
      ],
    });
    expect(drafts).toEqual([
      { key: 'security:e1', kind: 'SECURITY_PASSWORD', params: {}, link: '/perfil', occurredAt: at, userId: 'u1' },
      { key: 'security:e2', kind: 'SECURITY_AI_ACCESS', params: {}, link: '/perfil', occurredAt: at, userId: 'u2' },
    ]);
  });

  it('alerts once for a device first used lately, while it has an open session', () => {
    const agents = [
      { userId: 'u1', userAgent: CHROME_WINDOWS(140), firstAt: long },
      { userId: 'u1', userAgent: SAFARI_IPHONE, firstAt: at },
    ];
    const drafts = platformAlertDrafts({ ...none, agents, live: [{ userId: 'u1', userAgent: SAFARI_IPHONE }] });
    expect(drafts).toEqual([
      { key: 'device:u1:safari-ios', kind: 'NEW_DEVICE', params: {}, link: '/perfil', occurredAt: at, userId: 'u1' },
    ]);
    expect(JSON.stringify(drafts)).not.toContain('Mozilla');
    // The session of the new device was ended: nothing is left to warn about.
    expect(platformAlertDrafts({ ...none, agents, live: [] })).toEqual([]);
  });

  it('does not take a browser update, or signing in again, for a new device', () => {
    const drafts = platformAlertDrafts({
      ...none,
      agents: [
        { userId: 'u1', userAgent: CHROME_WINDOWS(140), firstAt: long },
        { userId: 'u1', userAgent: CHROME_WINDOWS(141), firstAt: at },
      ],
      live: [{ userId: 'u1', userAgent: CHROME_WINDOWS(141) }],
    });
    expect(drafts).toEqual([]);
  });

  it('does not take the device an account starts with for a new one', () => {
    const drafts = platformAlertDrafts({
      ...none,
      agents: [{ userId: 'u9', userAgent: SAFARI_IPHONE, firstAt: at }],
      live: [{ userId: 'u9', userAgent: SAFARI_IPHONE }],
    });
    expect(drafts).toEqual([]);
  });

  it('shows the tasks that gave up once per kind, by the kind only', () => {
    const early = new Date('2027-01-08T10:00:00Z');
    expect(
      platformAlertDrafts({
        ...none,
        jobs: [
          { kind: 'mail.sync', createdAt: early },
          { kind: 'mail.sync', createdAt: at },
          { kind: 'price-tracking.refresh', createdAt: early },
        ],
      }),
    ).toEqual([
      { key: 'job:mail.sync', kind: 'JOB_GAVE_UP', params: { name: 'mail.sync' }, link: '/', occurredAt: at },
      { key: 'job:price-tracking.refresh', kind: 'JOB_GAVE_UP', params: { name: 'price-tracking.refresh' }, link: '/', occurredAt: early },
    ]);
  });
});
