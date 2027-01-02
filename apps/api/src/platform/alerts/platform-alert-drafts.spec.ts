import { describe, expect, it } from 'vitest';
import { deviceKey, platformAlertDrafts } from './platform-alert-drafts';

const at = new Date('2027-01-09T08:00:00Z');

describe('platformAlertDrafts', () => {
  it('turns password and AI-access events into alerts for the person who did them, and ignores other actions', () => {
    const drafts = platformAlertDrafts({
      events: [
        { id: 'e1', action: 'password.changed', actorId: 'u1', occurredAt: at },
        { id: 'e2', action: 'api_token.issued', actorId: 'u2', occurredAt: at },
        { id: 'e3', action: 'transfer.paired', actorId: 'u1', occurredAt: at },
      ],
      sessions: [],
      seenBefore: new Set(),
      jobs: [],
    });
    expect(drafts).toEqual([
      { key: 'security:e1', kind: 'SECURITY_PASSWORD', params: {}, link: '/', occurredAt: at, userId: 'u1' },
      { key: 'security:e2', kind: 'SECURITY_AI_ACCESS', params: {}, link: '/', occurredAt: at, userId: 'u2' },
    ]);
  });

  it('alerts once per new device, the earliest session of it, and never for a device seen before', () => {
    const early = new Date('2027-01-08T10:00:00Z');
    const later = new Date('2027-01-08T12:00:00Z');
    const drafts = platformAlertDrafts({
      events: [],
      sessions: [
        { id: 's2', userId: 'u1', userAgent: 'Telemovel', createdAt: later },
        { id: 's1', userId: 'u1', userAgent: 'Telemovel', createdAt: early },
        { id: 's3', userId: 'u1', userAgent: 'Computador', createdAt: early },
      ],
      seenBefore: new Set([deviceKey('u1', 'Computador')]),
      jobs: [],
    });
    expect(drafts.map((d) => d.key)).toEqual(['device:s1']);
    expect(drafts[0]).toMatchObject({ kind: 'NEW_DEVICE', userId: 'u1', params: {} });
    expect(JSON.stringify(drafts)).not.toContain('Telemovel');
  });

  it('shows a task that gave up by its kind only', () => {
    expect(
      platformAlertDrafts({ events: [], sessions: [], seenBefore: new Set(), jobs: [{ id: 'j1', kind: 'price-tracking.refresh' }] }),
    ).toEqual([{ key: 'job:j1', kind: 'JOB_GAVE_UP', params: { name: 'price-tracking.refresh' }, link: '/' }]);
  });
});
