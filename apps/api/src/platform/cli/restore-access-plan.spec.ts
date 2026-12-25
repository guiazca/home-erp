import { describe, expect, it } from 'vitest';
import { restorableMembershipIds } from './restore-access-plan';

const revokedNow = new Date('2026-12-24T10:00:00Z');

describe('restore-access: which memberships come back (L3-07)', () => {
  it('reinstates a membership blocked by the restore, which records no revoker', () => {
    expect(restorableMembershipIds([{ id: 'm1', revokedAt: revokedNow, revokedById: null }])).toEqual(['m1']);
  });

  it('keeps a membership an administrator revoked on purpose, in any household', () => {
    expect(restorableMembershipIds([{ id: 'm2', revokedAt: revokedNow, revokedById: 'admin-of-B' }])).toEqual([]);
  });

  it('leaves active memberships alone', () => {
    expect(restorableMembershipIds([{ id: 'm3', revokedAt: null, revokedById: null }])).toEqual([]);
  });
});
