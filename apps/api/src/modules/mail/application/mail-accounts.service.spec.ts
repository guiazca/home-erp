import { describe, expect, it } from 'vitest';
import { InMemoryMailAccountsRepository } from './in-memory-mail-accounts-repository';
import { MailAccountsError, MailAccountsService } from './mail-accounts.service';
import type { MailActor } from '../domain/mail-access';
import type { MailAccountAuditEntry } from './mail-accounts.ports';

/** Synthetic identifiers only (ADR-0055, point 6). No real mailbox is used. */
const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const TITULAR = '0190b0a0-0000-7000-8000-000000000001';
const OTHER_MEMBER = '0190b0a0-0000-7000-8000-000000000002';
const OWNER = '0190b0a0-0000-7000-8000-000000000003';

const actor = (householdId: string, role: string, personId: string | null): MailActor => ({
  householdId,
  role,
  personId,
  userId: `user-${personId ?? 'none'}`,
});

const titular = actor(HOUSE_A, 'MEMBER', TITULAR);
const otherMember = actor(HOUSE_A, 'MEMBER', OTHER_MEMBER);
const owner = actor(HOUSE_A, 'OWNER', OWNER);
const viewer = actor(HOUSE_A, 'VIEWER', null);
const foreignOwner = actor(HOUSE_B, 'OWNER', OWNER);

function setup() {
  const repo = new InMemoryMailAccountsRepository();
  const audits: MailAccountAuditEntry[] = [];
  const requested: Array<[string, string]> = [];
  let counter = 0;
  const service = new MailAccountsService({
    repo,
    audit: { recordChange: (entry) => void audits.push(entry) },
    now: () => new Date('2026-12-25T10:00:00Z'),
    newId: () => `acc-${++counter}`,
    sync: {
      request: (householdId, accountId) => Promise.resolve(void requested.push([householdId, accountId])),
      pendingAccountIds: (householdId) => Promise.resolve(new Set(requested.filter(([h]) => h === householdId).map(([, id]) => id))),
    },
  });
  return { repo, service, audits, requested };
}

describe('MailAccountsService.connect', () => {
  it('registers an account for the titular of the actor, with the household and the holder set', async () => {
    const { service } = setup();
    const view = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    expect(view).toMatchObject({ id: 'acc-1', provider: 'GMAIL', label: 'Pessoal', status: 'CONNECTED', ownerVisible: false });
    expect(view).not.toHaveProperty('householdId');
    expect(view).not.toHaveProperty('holderPersonId');
  });

  it('refuses when the actor is not linked to a person (cannot be a titular)', async () => {
    const { service } = setup();
    await expect(service.connect(viewer, { provider: 'GMAIL', label: 'X', ownerVisible: false })).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_FORBIDDEN',
    });
  });

  it('refuses a label that is empty after trimming', async () => {
    const { service } = setup();
    await expect(service.connect(titular, { provider: 'GMAIL', label: '   ', ownerVisible: false })).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_LABEL_INVALID',
    });
  });
});

describe('MailAccountsService.list', () => {
  it('shows the OWNER the account of a holder who has left, even when it is hidden', async () => {
    const { service, repo } = setup();
    await repo.insert({
      id: 'acc-orfao',
      householdId: HOUSE_A,
      holderPersonId: TITULAR,
      provider: 'GMAIL',
      label: 'De quem saiu',
      providerAccountRef: null,
      status: 'CONNECTED',
      ownerVisible: false,
      holderActive: false,
      connectedAt: new Date('2026-12-01T00:00:00Z'),
      disconnectedAt: null,
      authorized: true,
      lastSyncedAt: null,
      lastSyncError: null,
    });

    expect((await service.list(owner)).map((a) => a.label)).toEqual(['De quem saiu']);
    expect(await service.list(otherMember)).toEqual([]);
  });

  it('shows the titular its own accounts, but not another member the same accounts', async () => {
    const { service } = setup();
    await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    expect((await service.list(titular)).map((a) => a.label)).toEqual(['Pessoal']);
    expect(await service.list(otherMember)).toEqual([]);
  });

  it('shows the OWNER an account only when the titular set ownerVisible', async () => {
    const { service } = setup();
    await service.connect(titular, { provider: 'GMAIL', label: 'Oculta', ownerVisible: false });
    await service.connect(titular, { provider: 'GMAIL', label: 'Visivel', ownerVisible: true });

    expect((await service.list(owner)).map((a) => a.label)).toEqual(['Visivel']);
  });

  it('never shows accounts of another household, even to its OWNER', async () => {
    const { service } = setup();
    await service.connect(titular, { provider: 'GMAIL', label: 'Visivel', ownerVisible: true });

    expect(await service.list(foreignOwner)).toEqual([]);
  });

  it('hides disconnected accounts from everyone', async () => {
    const { service } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Antiga', ownerVisible: true });
    await service.disconnect(titular, created.id);

    expect(await service.list(titular)).toEqual([]);
    expect(await service.list(owner)).toEqual([]);
  });

  it('never shows accounts to a viewer, even one with ownerVisible', async () => {
    const { service } = setup();
    await service.connect(titular, { provider: 'GMAIL', label: 'Visivel', ownerVisible: true });

    expect(await service.list(viewer)).toEqual([]);
  });
});

describe('MailAccountsService.setOwnerVisible', () => {
  it('lets only the titular change the flag', async () => {
    const { service } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    const updated = await service.setOwnerVisible(titular, created.id, true);
    expect(updated.ownerVisible).toBe(true);
  });

  it('records the change in the audit trail with the actor and only the changed field name', async () => {
    const { service, audits } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await service.setOwnerVisible(titular, created.id, true);

    expect(audits).toEqual([
      {
        householdId: HOUSE_A,
        accountId: created.id,
        actorUserId: titular.userId,
        action: 'MAIL_ACCOUNT_UPDATED',
        changedFields: ['ownerVisible'],
        occurredAt: new Date('2026-12-25T10:00:00Z'),
      },
    ]);
  });

  it('does not record an audit entry when the flag keeps its value', async () => {
    const { service, audits } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: true });

    await service.setOwnerVisible(titular, created.id, true);

    expect(audits).toEqual([]);
  });

  it('does not record an audit entry for a refused change', async () => {
    const { service, audits } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: true });

    await expect(service.setOwnerVisible(owner, created.id, false)).rejects.toBeInstanceOf(MailAccountsError);

    expect(audits).toEqual([]);
  });

  it('refuses the OWNER, who cannot change the flag for the titular', async () => {
    const { service } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: true });

    await expect(service.setOwnerVisible(owner, created.id, false)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_FORBIDDEN' });
  });

  it('answers not found for an account of another household (no existence leak)', async () => {
    const { service } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await expect(service.setOwnerVisible(foreignOwner, created.id, true)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
  });
});

describe('MailAccountsService.disconnect', () => {
  it('lets the OWNER disconnect the account of a holder who has left', async () => {
    const { service, repo } = setup();
    await repo.insert({
      id: 'acc-orfao',
      householdId: HOUSE_A,
      holderPersonId: TITULAR,
      provider: 'GMAIL',
      label: 'De quem saiu',
      providerAccountRef: null,
      status: 'CONNECTED',
      ownerVisible: false,
      holderActive: false,
      connectedAt: new Date('2026-12-01T00:00:00Z'),
      disconnectedAt: null,
      authorized: true,
      lastSyncedAt: null,
      lastSyncError: null,
    });

    await expect(service.disconnect(owner, 'acc-orfao')).resolves.toMatchObject({ status: 'DISCONNECTED' });
  });

  it('marks the account disconnected, only for the titular', async () => {
    const { service, repo } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await expect(service.disconnect(owner, created.id)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    await service.disconnect(titular, created.id);

    const stored = repo.get(HOUSE_A, created.id);
    expect(stored?.status).toBe('DISCONNECTED');
    expect(stored?.disconnectedAt).toEqual(new Date('2026-12-25T10:00:00Z'));
  });

  it('is an explicit not-found for an unknown account', async () => {
    const { service } = setup();
    await expect(service.disconnect(titular, 'missing')).rejects.toBeInstanceOf(MailAccountsError);
    await expect(service.disconnect(titular, 'missing')).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
  });
});

describe('MailAccountsService.disconnect revokes the provider access (ADR-0055, point 3)', () => {
  function withRevoker(revokeAccess: (householdId: string, accountId: string) => Promise<void>) {
    const repo = new InMemoryMailAccountsRepository();
    const service = new MailAccountsService({
      repo,
      audit: { recordChange: () => undefined },
      now: () => new Date('2026-12-25T10:00:00Z'),
      newId: () => 'acc-revoke',
      sync: { request: () => Promise.resolve(), pendingAccountIds: () => Promise.resolve(new Set()) },
      revokeAccess,
    });
    return { repo, service };
  }

  it('revokes while the account is still connected, so the stored token can still be read', async () => {
    const seen: string[] = [];
    const h = withRevoker(async (householdId, accountId) => {
      seen.push((await h.repo.findById(householdId, accountId))?.status ?? 'missing');
    });
    const created = await h.service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await h.service.disconnect(titular, created.id);

    expect(seen).toEqual(['CONNECTED']);
  });

  it('disconnects even when the provider cannot be reached', async () => {
    const h = withRevoker(() => Promise.reject(new Error('rede')));
    const created = await h.service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await expect(h.service.disconnect(titular, created.id)).resolves.toMatchObject({ status: 'DISCONNECTED' });
  });

  it('lets the OWNER disconnect an account the titular made visible, and revokes its access', async () => {
    const seen: string[] = [];
    const h = withRevoker((_householdId, accountId) => Promise.resolve(void seen.push(accountId)));
    const created = await h.service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: true });

    await expect(h.service.disconnect(owner, created.id)).resolves.toMatchObject({ status: 'DISCONNECTED' });
    expect(seen).toEqual([created.id]);
  });

  it('does not revoke for the OWNER when the titular did not make the account visible', async () => {
    const seen: string[] = [];
    const h = withRevoker((_householdId, accountId) => Promise.resolve(void seen.push(accountId)));
    const created = await h.service.connect(titular, { provider: 'GMAIL', label: 'Oculta', ownerVisible: false });

    await expect(h.service.disconnect(owner, created.id)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    expect(seen).toEqual([]);
  });
});

describe('MailAccountsService.requestSync', () => {
  const authorized = async (ownerVisible = false) => {
    const h = setup();
    const created = await h.service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible });
    const row = h.repo.get(HOUSE_A, created.id);
    if (row) await h.repo.insert({ ...row, authorized: true });
    return { ...h, id: created.id };
  };

  it('asks for a read of an authorized account, and says it is waiting', async () => {
    const { service, id, requested } = await authorized();

    await expect(service.requestSync(titular, id)).resolves.toMatchObject({ authorized: true, isHolder: true, syncing: true });

    expect(requested).toEqual([[HOUSE_A, id]]);
    await expect(service.list(titular)).resolves.toMatchObject([{ id, syncing: true }]);
  });

  it('refuses an account whose holder has not authorized it yet, and queues nothing', async () => {
    const { service, requested } = setup();
    const created = await service.connect(titular, { provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });

    await expect(service.requestSync(titular, created.id)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_AUTHORIZED' });
    expect(requested).toEqual([]);
  });

  it('is not found for another household, another member, or the OWNER of a hidden account', async () => {
    const { service, id, requested } = await authorized();

    for (const stranger of [foreignOwner, otherMember, owner, viewer]) {
      await expect(service.requestSync(stranger, id)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    }
    expect(requested).toEqual([]);
  });

  it('lets the OWNER ask when the titular made the account visible, without being taken for its holder', async () => {
    const { service, id } = await authorized(true);

    await expect(service.requestSync(owner, id)).resolves.toMatchObject({ isHolder: false, syncing: true });
  });
});
