import { describe, expect, it, vi } from 'vitest';
import type { MailAccountRecord } from './mail-accounts.ports';
import { MailBlockedSendersService } from './mail-blocked-senders.service';

/** Synthetic data only (ADR-0055). */
const HOUSE = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const HOLDER = '44444444-4444-4444-8444-444444444444';
const NOW = new Date('2026-12-30T00:00:00Z');
const SENDER = 'news@shop.test';

const holder = { householdId: HOUSE, role: 'MEMBER', personId: HOLDER, userId: 'u1' };
const owner = { householdId: HOUSE, role: 'OWNER', personId: 'other', userId: 'u2' };

const setup = (overrides: Partial<MailAccountRecord> = {}) => {
  const record: MailAccountRecord = {
    id: ACCOUNT,
    householdId: HOUSE,
    holderPersonId: HOLDER,
    provider: 'GMAIL',
    label: 'Conta sintetica',
    providerAccountRef: 'Pessoa@example.test',
    status: 'CONNECTED',
    ownerVisible: false,
    holderActive: true,
    connectedAt: NOW,
    disconnectedAt: null,
    authorized: true,
    lastSyncedAt: null,
    lastSyncError: null,
    ...overrides,
  };
  const blocked = new Map<string, Date>();
  const recordChange = vi.fn();
  const service = new MailBlockedSendersService({
    accounts: { findById: () => Promise.resolve(record) },
    store: {
      list: () => Promise.resolve([...blocked].map(([sender, blockedAt]) => ({ sender, blockedAt }))),
      add: (_h, _a, sender, at) => Promise.resolve(!blocked.has(sender) && !!blocked.set(sender, at)),
      remove: (_h, _a, sender) => Promise.resolve(blocked.delete(sender)),
    },
    audit: { recordChange },
    now: () => NOW,
  });
  return { service, blocked, recordChange };
};

describe('MailBlockedSendersService', () => {
  it('blocks the address as it is stored, once however often it is asked, and audits no address', async () => {
    const { service, recordChange } = setup();
    await service.block(holder, ACCOUNT, ' News@Shop.test ');
    await service.block(holder, ACCOUNT, SENDER);

    expect(await service.list(holder, ACCOUNT)).toEqual([{ sender: SENDER, blockedAt: NOW.toISOString() }]);
    expect(recordChange).toHaveBeenCalledTimes(1);
    expect(recordChange.mock.calls[0]?.[0]).toMatchObject({ action: 'MAIL_SENDER_BLOCKED', actorUserId: 'u1' });
    expect(JSON.stringify(recordChange.mock.calls)).not.toContain('shop.test');
  });

  it('unblocks, and does nothing the second time', async () => {
    const { service, blocked, recordChange } = setup();
    await service.block(holder, ACCOUNT, SENDER);
    await service.unblock(holder, ACCOUNT, SENDER);
    await service.unblock(holder, ACCOUNT, SENDER);
    expect(blocked.size).toBe(0);
    expect(recordChange.mock.calls.map(([entry]) => (entry as { action: string }).action)).toEqual([
      'MAIL_SENDER_BLOCKED',
      'MAIL_SENDER_UNBLOCKED',
    ]);
  });

  it('refuses the address of the mailbox itself, whose sent messages would go to the trash', async () => {
    const { service, blocked } = setup();
    await expect(service.block(holder, ACCOUNT, 'pessoa@example.test')).rejects.toMatchObject({ code: 'MAIL_BLOCK_OWN_ADDRESS' });
    await expect(service.block(holder, ACCOUNT, 'nao-e-endereco')).rejects.toMatchObject({ code: 'MAIL_BLOCK_SENDER_INVALID' });
    expect(blocked.size).toBe(0);
  });

  it('is not found for who may not see the account, and refuses one that was never authorized', async () => {
    const { service } = setup();
    for (const call of [service.list(owner, ACCOUNT), service.block(owner, ACCOUNT, SENDER), service.unblock(owner, ACCOUNT, SENDER)]) {
      await expect(call).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    }
    await expect(setup({ authorized: false }).service.block(holder, ACCOUNT, SENDER)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_AUTHORIZED',
    });
  });
});
