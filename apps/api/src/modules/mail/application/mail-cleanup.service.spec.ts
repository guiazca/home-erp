import { MailProviderError } from '../domain/mail-provider';
import { describe, expect, it, vi } from 'vitest';
import type { MailCleanupPlan, MailCleanupSelection } from '../domain/mail-cleanup';
import type { MailPolicy } from '../domain/mail-classification';
import type { MailTrashProvider } from '../domain/mail-provider';
import type { MailAccountRecord } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
import { MailCleanupService, type MailCleanupDeps } from './mail-cleanup.service';

/** Synthetic identifiers and metadata only (ADR-0055, emenda de 28/12/2026). No real mailbox is used. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const HOUSE_B = '22222222-2222-4222-8222-222222222222';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const HOLDER = '44444444-4444-4444-8444-444444444444';
const OTHER_PERSON = '55555555-5555-4555-8555-555555555555';
const NOW = new Date('2026-12-28T00:00:00Z');
const POLICY: MailPolicy = { oldAfterDays: 365, largeAttachmentBytes: 10 * 1024 * 1024 };
const SELECTION: MailCleanupSelection = { senders: ['loja@example.test'], olderThanDays: undefined, onlyLargeAttachments: undefined };

const account = (overrides: Partial<MailAccountRecord> = {}): MailAccountRecord => ({
  id: ACCOUNT,
  householdId: HOUSE_A,
  holderPersonId: HOLDER,
  provider: 'GMAIL',
  label: 'Conta sintetica',
  providerAccountRef: null,
  status: 'CONNECTED',
  ownerVisible: false,
  holderActive: true,
  connectedAt: new Date('2026-12-01T00:00:00Z'),
  disconnectedAt: null,
  authorized: true,
  lastSyncedAt: null,
  lastSyncError: null,
  ...overrides,
});

const plan = (overrides: Partial<MailCleanupPlan> = {}): MailCleanupPlan => ({
  action: 'move-to-trash',
  requiresConfirmation: true,
  providerMessageIds: ['m1', 'm2'],
  accountIds: [ACCOUNT],
  messageCount: 2,
  totalBytes: 4096,
  remainingCount: 0,
  ...overrides,
});

const titular = { householdId: HOUSE_A, role: 'MEMBER', personId: HOLDER, userId: 'u1' };
const ownerWithoutFlag = { householdId: HOUSE_A, role: 'OWNER', personId: OTHER_PERSON, userId: 'u2' };

const setup = (
  options: {
    record?: MailAccountRecord | null;
    preview?: MailCleanupPlan;
    provider?: MailTrashProvider | null;
  } = {},
) => {
  const record = options.record === undefined ? account() : options.record;
  const trashMessage = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
  const provider = options.provider === undefined ? { trashMessage } : options.provider;
  const findById = vi.fn().mockResolvedValue(record);
  const cleanupPreview = vi.fn().mockResolvedValue(options.preview ?? plan());
  const removeMetadata = vi.fn().mockResolvedValue(undefined);
  const recordTrash = vi.fn().mockResolvedValue(undefined);
  const deps: MailCleanupDeps = {
    accounts: { findById },
    messages: { cleanupPreview },
    trashProviderFor: vi.fn().mockReturnValue(provider),
    metadata: { removeMetadata },
    audit: { recordTrash },
    now: () => NOW,
  };
  return { service: new MailCleanupService(deps), trashMessage, findById, cleanupPreview, removeMetadata, recordTrash, deps };
};

const CONFIRMED = { messageCount: 2, totalBytes: 4096 };

describe('MailCleanupService.execute (ADR-0055, emenda 28/12/2026: move to trash after confirmation)', () => {
  it('moves the previewed messages to the trash, removes their metadata and audits only the count', async () => {
    const { service, trashMessage, removeMetadata, recordTrash } = setup();

    const result = await service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED);

    expect(trashMessage.mock.calls).toEqual([['m1'], ['m2']]);
    expect(removeMetadata).toHaveBeenCalledWith(HOUSE_A, ACCOUNT, ['m1', 'm2']);
    expect(recordTrash).toHaveBeenCalledWith({
      householdId: HOUSE_A,
      accountId: ACCOUNT,
      actorUserId: 'u1',
      trashedCount: 2,
      occurredAt: NOW,
    });
    expect(result).toEqual({ trashed: 2 });
  });

  it('calls no provider and changes nothing when the confirmation does not match the preview', async () => {
    const { service, trashMessage, removeMetadata, recordTrash } = setup();

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, { messageCount: 3, totalBytes: 4096 })).rejects.toMatchObject({
      code: 'MAIL_CLEANUP_CONFIRMATION_MISMATCH',
    });
    expect(trashMessage).not.toHaveBeenCalled();
    expect(removeMetadata).not.toHaveBeenCalled();
    expect(recordTrash).not.toHaveBeenCalled();
  });

  it('refuses an empty selection before any provider call', async () => {
    const { service, trashMessage } = setup({ preview: plan({ providerMessageIds: [], messageCount: 0, totalBytes: 0 }) });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, { messageCount: 0, totalBytes: 0 })).rejects.toMatchObject({
      code: 'MAIL_CLEANUP_EMPTY',
    });
    expect(trashMessage).not.toHaveBeenCalled();
  });

  it('treats an account of another household as not found and calls nothing', async () => {
    const { service, trashMessage, deps } = setup({ record: null });
    const otherHousehold = { householdId: HOUSE_B, role: 'OWNER', personId: OTHER_PERSON, userId: 'u9' };

    await expect(service.execute(otherHousehold, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
    expect(deps.accounts.findById).toHaveBeenCalledWith(HOUSE_B, ACCOUNT);
    expect(trashMessage).not.toHaveBeenCalled();
  });

  it('lets the OWNER act only when the account is visible or its holder has left', async () => {
    const { service, trashMessage } = setup({ record: account({ ownerVisible: false, holderActive: true }) });

    await expect(service.execute(ownerWithoutFlag, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toBeInstanceOf(MailAccountsError);
    expect(trashMessage).not.toHaveBeenCalled();
  });

  it('refuses a disconnected account as not found', async () => {
    const { service, trashMessage } = setup({ record: account({ status: 'DISCONNECTED' }) });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
    expect(trashMessage).not.toHaveBeenCalled();
  });

  it('reports a provider that cannot move messages for this account, without calling anything', async () => {
    const { service, removeMetadata } = setup({ provider: null });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({
      code: 'MAIL_PROVIDER_UNAVAILABLE',
    });
    expect(removeMetadata).not.toHaveBeenCalled();
  });

  it('stops at a provider failure, removes only the metadata of messages already moved and audits them', async () => {
    const trashMessage = vi
      .fn<(id: string) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('gmail request failed with status 500'));
    const { service, removeMetadata, recordTrash } = setup({ provider: { trashMessage } });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({
      code: 'MAIL_TRASH_FAILED',
    });
    expect(trashMessage).toHaveBeenCalledTimes(2);
    expect(removeMetadata).toHaveBeenCalledWith(HOUSE_A, ACCOUNT, ['m1']);
    expect(recordTrash).toHaveBeenCalledWith(expect.objectContaining({ trashedCount: 1 }));
  });

  it.each([
    ['unauthorized', 'MAIL_GMAIL_RECONNECT'],
    ['rate-limited', 'MAIL_TRASH_RATE_LIMITED'],
  ] as const)('tells the holder what to do when Gmail answers %s', async (failure, code) => {
    const trashMessage = vi.fn().mockRejectedValue(new MailProviderError('synthetic refusal', failure));
    const { service } = setup({ provider: { trashMessage } });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({ code });
  });

  it('writes no audit entry and keeps all metadata when the first move fails', async () => {
    const trashMessage = vi.fn().mockRejectedValue(new Error('gmail request failed with status 503'));
    const { service, removeMetadata, recordTrash } = setup({ provider: { trashMessage } });

    await expect(service.execute(titular, ACCOUNT, SELECTION, POLICY, CONFIRMED)).rejects.toMatchObject({ code: 'MAIL_TRASH_FAILED' });
    expect(removeMetadata).not.toHaveBeenCalled();
    expect(recordTrash).not.toHaveBeenCalled();
  });
});
