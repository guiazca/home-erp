import { describe, expect, it } from 'vitest';
import { canManageMailAccount, canReadMailAccount, type MailAccountAccess } from './mail-access';

/** Synthetic data only: no real mailbox, person or household is used here (ADR-0055, point 6). */
const HOUSEHOLD = 'hh-synthetic-1';
const OTHER_HOUSEHOLD = 'hh-synthetic-2';
const HOLDER = 'person-holder';
const OTHER_MEMBER = 'person-other';

const account = (overrides: Partial<MailAccountAccess> = {}): MailAccountAccess => ({
  householdId: HOUSEHOLD,
  holderPersonId: HOLDER,
  ownerVisible: false,
  holderActive: true,
  disconnected: false,
  ...overrides,
});

const actor = (overrides: Partial<{ householdId: string; role: string; personId: string | null }> = {}) => ({
  householdId: HOUSEHOLD,
  role: 'MEMBER',
  personId: OTHER_MEMBER,
  ...overrides,
});

describe('canReadMailAccount (ADR-0055, point 5)', () => {
  it('lets the holder read their own connected account', () => {
    expect(canReadMailAccount(actor({ personId: HOLDER }), account())).toBe(true);
  });

  it('denies every other member when owner_visible is off, including OWNER', () => {
    expect(canReadMailAccount(actor({ role: 'OWNER', personId: null }), account())).toBe(false);
    expect(canReadMailAccount(actor({ role: 'MEMBER' }), account())).toBe(false);
    expect(canReadMailAccount(actor({ role: 'VIEWER' }), account())).toBe(false);
  });

  it('lets OWNER read when the holder set owner_visible', () => {
    const visible = account({ ownerVisible: true });
    expect(canReadMailAccount(actor({ role: 'OWNER', personId: null }), visible)).toBe(true);
  });

  it('never lets MEMBER or VIEWER read through owner_visible', () => {
    const visible = account({ ownerVisible: true });
    expect(canReadMailAccount(actor({ role: 'MEMBER' }), visible)).toBe(false);
    expect(canReadMailAccount(actor({ role: 'VIEWER' }), visible)).toBe(false);
  });

  it('denies any actor from another household, even when owner_visible is on', () => {
    const visible = account({ ownerVisible: true });
    expect(canReadMailAccount(actor({ householdId: OTHER_HOUSEHOLD, role: 'OWNER' }), visible)).toBe(false);
    expect(canReadMailAccount(actor({ householdId: OTHER_HOUSEHOLD, personId: HOLDER }), account())).toBe(false);
  });

  it('denies everyone once the account is disconnected', () => {
    const gone = account({ disconnected: true, ownerVisible: true });
    expect(canReadMailAccount(actor({ personId: HOLDER }), gone)).toBe(false);
    expect(canReadMailAccount(actor({ role: 'OWNER', personId: null }), gone)).toBe(false);
  });

  it('fails closed for an unknown role: only the holder can read', () => {
    const visible = account({ ownerVisible: true });
    expect(canReadMailAccount(actor({ role: 'ADMIN' }), visible)).toBe(false);
    expect(canReadMailAccount(actor({ role: 'ADMIN', personId: HOLDER }), account())).toBe(true);
  });

  it('never treats a missing person as the holder', () => {
    expect(canReadMailAccount(actor({ personId: null }), account())).toBe(false);
  });
});

describe('canManageMailAccount (ADR-0055, point 1)', () => {
  it('allows only the holder to connect, renew or disconnect', () => {
    expect(canManageMailAccount(actor({ personId: HOLDER }), account())).toBe(true);
  });

  it('lets OWNER manage someone else’s account when the titular set owner_visible (owner decision, 24/12)', () => {
    const visible = account({ ownerVisible: true });
    expect(canManageMailAccount(actor({ role: 'OWNER', personId: null }), visible)).toBe(true);
  });

  it('denies OWNER management when owner_visible is off', () => {
    expect(canManageMailAccount(actor({ role: 'OWNER', personId: null }), account())).toBe(false);
  });

  it('never lets MEMBER or VIEWER manage, even with owner_visible on', () => {
    const visible = account({ ownerVisible: true });
    expect(canManageMailAccount(actor({ role: 'MEMBER' }), visible)).toBe(false);
    expect(canManageMailAccount(actor({ role: 'VIEWER' }), visible)).toBe(false);
  });

  it('denies management of a disconnected account and of another household', () => {
    expect(canManageMailAccount(actor({ personId: HOLDER }), account({ disconnected: true }))).toBe(false);
    expect(canManageMailAccount(actor({ householdId: OTHER_HOUSEHOLD, personId: HOLDER }), account())).toBe(false);
  });
});

describe('mail account of an archived holder (ADR-0055, point 1; owner decision 28/12/2026)', () => {
  const OWNER_ROLE_ACTOR = { householdId: HOUSEHOLD, role: 'OWNER', personId: OTHER_MEMBER };

  it('lets the household OWNER read and disconnect it when the holder has left, even if hidden', () => {
    const orphan = account({ holderActive: false, ownerVisible: false });

    expect(canReadMailAccount(OWNER_ROLE_ACTOR, orphan)).toBe(true);
    expect(canManageMailAccount(OWNER_ROLE_ACTOR, orphan)).toBe(true);
  });

  it('keeps a hidden account of an active holder away from the OWNER', () => {
    const hidden = account({ holderActive: true, ownerVisible: false });

    expect(canReadMailAccount(OWNER_ROLE_ACTOR, hidden)).toBe(false);
    expect(canManageMailAccount(OWNER_ROLE_ACTOR, hidden)).toBe(false);
  });

  it('does not let a plain member manage an orphan account', () => {
    const orphan = account({ holderActive: false, ownerVisible: false });

    expect(canManageMailAccount({ householdId: HOUSEHOLD, role: 'MEMBER', personId: OTHER_MEMBER }, orphan)).toBe(false);
  });

  it('does not extend the orphan rule to another household', () => {
    const orphan = account({ holderActive: false, ownerVisible: false });

    expect(canManageMailAccount({ householdId: OTHER_HOUSEHOLD, role: 'OWNER', personId: OTHER_MEMBER }, orphan)).toBe(false);
  });
});
