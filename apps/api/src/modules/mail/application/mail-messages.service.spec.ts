import { describe, expect, it, vi } from 'vitest';
import type { MailMessageMetadata, MailPolicy } from '../domain/mail-classification';
import { MailAccountsError } from './mail-accounts.service';
import type { MailAccountRecord } from './mail-accounts.ports';
import { MailMessagesService } from './mail-messages.service';

/** Synthetic identifiers and metadata only (ADR-0055, point 6). No real mailbox is used. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const HOLDER = '44444444-4444-4444-8444-444444444444';
const OTHER_PERSON = '55555555-5555-4555-8555-555555555555';
const NOW = new Date('2026-12-27T00:00:00Z');
const POLICY: MailPolicy = { oldAfterDays: 365, largeAttachmentBytes: 10 * 1024 * 1024 };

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

const message = (id: string, overrides: Partial<MailMessageMetadata> = {}): MailMessageMetadata => ({
  providerMessageId: id,
  sender: 'loja@example.test',
  subject: 'Assunto sintético',
  receivedAt: new Date('2026-12-10T00:00:00Z'),
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
  ...overrides,
});

const setup = (record: MailAccountRecord | null = account(), messages: MailMessageMetadata[] = [message('m1')]) => {
  const findById = vi.fn().mockResolvedValue(record);
  const listMetadata = vi.fn().mockResolvedValue(messages);
  const findMetadata = vi.fn((_h: string, _a: string, id: string) =>
    Promise.resolve(messages.find((m) => m.providerMessageId === id) ?? null),
  );
  const audit = { recordChange: vi.fn() };
  const service = new MailMessagesService({
    accounts: { findById },
    metadata: { listMetadata, findMetadata },
    audit,
    now: () => new Date('2026-12-30T10:00:00Z'),
  });
  return { service, findById, listMetadata, findMetadata, audit };
};

const setupWithReader = (
  record: MailAccountRecord | null,
  messages: MailMessageMetadata[],
  textReaderFor: (account: MailAccountRecord) => { readMessageText: (id: string) => Promise<{ text: string; truncated: boolean }> } | null,
) => {
  const audit = { recordChange: vi.fn() };
  const service = new MailMessagesService({
    accounts: { findById: vi.fn().mockResolvedValue(record) },
    metadata: {
      listMetadata: vi.fn().mockResolvedValue(messages),
      findMetadata: vi.fn((_h: string, _a: string, id: string) =>
        Promise.resolve(messages.find((m) => m.providerMessageId === id) ?? null),
      ),
    },
    audit,
    now: () => new Date('2026-12-30T10:00:00Z'),
    textReaderFor,
  });
  return { service, audit };
};

const titular = { householdId: HOUSE_A, role: 'MEMBER', personId: HOLDER, userId: 'u1' };
const ownerWithoutFlag = { householdId: HOUSE_A, role: 'OWNER', personId: OTHER_PERSON, userId: 'u2' };
const ownerWithFlag = { ...ownerWithoutFlag };

describe('MailMessagesService.search (ADR-0055, points 5 and 6)', () => {
  it('lets the titular read the metadata of an account, scoped to its household', async () => {
    const { service, findById, listMetadata } = setup();

    const result = await service.search(titular, ACCOUNT, {}, POLICY, NOW);

    expect(findById).toHaveBeenCalledWith(HOUSE_A, ACCOUNT);
    expect(listMetadata).toHaveBeenCalledWith(HOUSE_A, ACCOUNT);
    expect(result.total).toBe(1);
    expect(result.messages[0]).toMatchObject({ providerMessageId: 'm1', sender: 'loja@example.test', attachmentBytes: 0 });
  });

  it('hides an account of another household as if it did not exist', async () => {
    const { service, listMetadata } = setup(null);

    await expect(service.search(titular, ACCOUNT, {}, POLICY, NOW)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    expect(listMetadata).not.toHaveBeenCalled();
  });

  it('denies the OWNER without the owner-visible flag, as not found', async () => {
    const { service, listMetadata } = setup(account({ ownerVisible: false }));

    await expect(service.search(ownerWithoutFlag, ACCOUNT, {}, POLICY, NOW)).rejects.toBeInstanceOf(MailAccountsError);
    expect(listMetadata).not.toHaveBeenCalled();
  });

  it('lets the OWNER read when the titular set the owner-visible flag', async () => {
    const { service } = setup(account({ ownerVisible: true }));

    const result = await service.search(ownerWithFlag, ACCOUNT, {}, POLICY, NOW);

    expect(result.total).toBe(1);
  });

  it('denies a MEMBER who is not the titular even with the flag set', async () => {
    const { service } = setup(account({ ownerVisible: true }));
    const member = { householdId: HOUSE_A, role: 'MEMBER', personId: OTHER_PERSON, userId: 'u3' };

    await expect(service.search(member, ACCOUNT, {}, POLICY, NOW)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
  });

  it('denies reads of a disconnected account', async () => {
    const { service } = setup(account({ status: 'DISCONNECTED', disconnectedAt: NOW }));

    await expect(service.search(titular, ACCOUNT, {}, POLICY, NOW)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
  });

  it('applies the search filters and the page limit', async () => {
    const messages = [message('a', { subject: 'Boletim' }), message('b'), message('c', { subject: 'Boletim mensal' })];
    const { service } = setup(account(), messages);

    const result = await service.search(titular, ACCOUNT, { text: 'boletim' }, POLICY, NOW, { limit: 1 });

    expect(result.total).toBe(2);
    expect(result.messages.map((m) => m.providerMessageId)).toEqual(['a']);
  });

  it('marks subscriptions, old messages and large attachments in each row', async () => {
    const messages = [
      message('news', { listUnsubscribe: '<mailto:unsub@example.test>', receivedAt: new Date('2025-01-01T00:00:00Z') }),
      message('big', { hasAttachments: true, attachmentBytes: 20 * 1024 * 1024 }),
    ];
    const { service } = setup(account(), messages);

    const result = await service.search(titular, ACCOUNT, {}, POLICY, NOW);
    const news = result.messages.find((m) => m.providerMessageId === 'news');
    const big = result.messages.find((m) => m.providerMessageId === 'big');

    expect(news).toMatchObject({ isSubscription: true, isOld: true, hasLargeAttachment: false });
    expect(big).toMatchObject({ isSubscription: false, isOld: false, hasLargeAttachment: true });
  });

  it('rejects an invalid page limit before reading anything', async () => {
    const { service, listMetadata } = setup();

    await expect(service.search(titular, ACCOUNT, {}, POLICY, NOW, { limit: 0 })).rejects.toThrow(RangeError);
    expect(listMetadata).not.toHaveBeenCalled();
  });
});

describe('MailMessagesService.summary', () => {
  it('counts subscriptions by sender, old messages and large attachments', async () => {
    const messages = [
      message('n1', { sender: 'news@example.test', listUnsubscribe: '<mailto:u@example.test>', sizeBytes: 100 }),
      message('n2', { sender: 'news@example.test', listUnsubscribe: '<mailto:u@example.test>', sizeBytes: 300 }),
      message('old', { receivedAt: new Date('2024-01-01T00:00:00Z') }),
      message('big', { hasAttachments: true, attachmentBytes: 20 * 1024 * 1024 }),
    ];
    const { service } = setup(account(), messages);

    const summary = await service.summary(titular, ACCOUNT, POLICY, NOW);

    expect(summary.messageCount).toBe(4);
    expect(summary.oldCount).toBe(1);
    expect(summary.largeAttachmentCount).toBe(1);
    expect(summary.subscriptionSenders).toEqual([{ sender: 'news@example.test', messageCount: 2, totalBytes: 400 }]);
  });

  it('lists every sender, not only subscriptions, ranked by total size', async () => {
    const messages = [
      message('g1', { sender: 'github@example.test', sizeBytes: 100 }),
      message('g2', { sender: 'github@example.test', sizeBytes: 100 }),
      message('b1', { sender: 'banco@example.test', sizeBytes: 900 }),
    ];
    const { service } = setup(account(), messages);

    const summary = await service.summary(titular, ACCOUNT, POLICY, NOW);

    expect(summary.senders).toEqual([
      { sender: 'banco@example.test', messageCount: 1, totalBytes: 900 },
      { sender: 'github@example.test', messageCount: 2, totalBytes: 200 },
    ]);
  });
});

describe('MailMessagesService.cleanupPreview (ADR-0055, cleanup rules)', () => {
  const big = (id: string, sender: string) =>
    message(id, { sender, hasAttachments: true, attachmentBytes: 20 * 1024 * 1024, sizeBytes: 21 * 1024 * 1024 });

  it('previews the messages of the chosen sender and changes nothing', async () => {
    const { service, listMetadata } = setup(account(), [message('m1', { sender: 'a@x.test' }), message('m2', { sender: 'b@x.test' })]);

    const plan = await service.cleanupPreview(titular, ACCOUNT, { senders: ['a@x.test'] }, POLICY, NOW);

    expect(plan).toMatchObject({ action: 'move-to-trash', requiresConfirmation: true, messageCount: 1, providerMessageIds: ['m1'] });
    expect(listMetadata).toHaveBeenCalledTimes(1);
  });

  it('selects nothing without criteria, so an empty request never touches the mailbox', async () => {
    const { service } = setup(account(), [message('m1')]);

    const plan = await service.cleanupPreview(titular, ACCOUNT, {}, POLICY, NOW);

    expect(plan.messageCount).toBe(0);
  });

  it('applies the large-attachment criterion with the same policy as the summary', async () => {
    const { service } = setup(account(), [big('big', 'a@x.test'), message('small', { sender: 'a@x.test' })]);

    const plan = await service.cleanupPreview(titular, ACCOUNT, { onlyLargeAttachments: true }, POLICY, NOW);

    expect(plan.providerMessageIds).toEqual(['big']);
  });

  it('reports an account the actor may not read as not found, without reading its metadata', async () => {
    const { service, listMetadata } = setup(null);

    await expect(service.cleanupPreview(titular, ACCOUNT, { senders: ['a@x.test'] }, POLICY, NOW)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
    expect(listMetadata).not.toHaveBeenCalled();
  });
});

describe('MailMessagesService.unsubscribePreview (ADR-0055, subscription cancellation, preview only)', () => {
  const HTTPS_HEADER = '<https://lista.example.test/cancelar?id=1>, <mailto:cancelar@example.test>';

  it('chooses the safe target of the newest subscription message from the sender', async () => {
    const { service } = setup(account(), [
      message('antiga', {
        sender: 'news@example.test',
        receivedAt: new Date('2026-11-01T00:00:00Z'),
        listUnsubscribe: '<https://old.example.test/x>',
      }),
      message('nova', { sender: 'news@example.test', receivedAt: new Date('2026-12-20T00:00:00Z'), listUnsubscribe: HTTPS_HEADER }),
      message('outra', {
        sender: 'outro@example.test',
        receivedAt: new Date('2026-12-25T00:00:00Z'),
        listUnsubscribe: '<https://outro.example.test/x>',
      }),
    ]);

    const preview = await service.unsubscribePreview(titular, ACCOUNT, 'news@example.test');

    expect(preview).toEqual({
      sender: 'news@example.test',
      basedOnMessageCount: 2,
      target: {
        kind: 'mailto',
        address: 'cancelar@example.test',
        subject: null,
        body: null,
        pageUrl: 'https://lista.example.test/cancelar?id=1',
      },
    });
  });

  it('reports no target when no message from the sender carries a List-Unsubscribe header', async () => {
    const { service } = setup(account(), [message('m1', { sender: 'pessoa@example.test', listUnsubscribe: null })]);

    const preview = await service.unsubscribePreview(titular, ACCOUNT, 'pessoa@example.test');

    expect(preview).toEqual({ sender: 'pessoa@example.test', basedOnMessageCount: 0, target: { kind: 'none', reason: 'no-header' } });
  });

  it('falls back to a mailto target only when no https target is safe, and never sends it', async () => {
    const { service } = setup(account(), [
      message('m1', {
        sender: 'a@example.test',
        listUnsubscribe: '<http://insegura.example.test/x>, <mailto:cancelar@example.test?subject=sair>',
      }),
    ]);

    const preview = await service.unsubscribePreview(titular, ACCOUNT, 'a@example.test');

    expect(preview.target).toEqual({ kind: 'mailto', address: 'cancelar@example.test', subject: 'sair', body: null, pageUrl: null });
  });

  it('denies the OWNER without the owner-visible flag, as not found', async () => {
    const { service } = setup(account({ ownerVisible: false }), [message('m1', { listUnsubscribe: HTTPS_HEADER })]);

    await expect(service.unsubscribePreview(ownerWithoutFlag, ACCOUNT, 'loja@example.test')).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
  });

  it('hides an account of another household as not found', async () => {
    const { service } = setup(account({ householdId: '99999999-9999-4999-8999-999999999999' }), [
      message('m1', { listUnsubscribe: HTTPS_HEADER }),
    ]);

    await expect(service.unsubscribePreview(titular, ACCOUNT, 'loja@example.test')).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
  });
});

describe('MailMessagesService.messageText (ADR-0055, reading on demand)', () => {
  const readerReturning = () => {
    const readMessageText = vi.fn(() => Promise.resolve({ text: 'Corpo sintetico', truncated: false }));
    return { readMessageText, textReaderFor: vi.fn(() => ({ readMessageText })) };
  };

  it('returns the text of a stored message, read through the provider reader', async () => {
    const { textReaderFor, readMessageText } = readerReturning();
    const { service } = setupWithReader(account(), [message('m1', { subject: 'Fatura sintetica' })], textReaderFor);

    const detail = await service.messageText(titular, ACCOUNT, 'm1', POLICY, NOW);

    expect(readMessageText).toHaveBeenCalledWith('m1');
    expect(detail).toMatchObject({ providerMessageId: 'm1', subject: 'Fatura sintetica', text: 'Corpo sintetico', truncated: false });
  });

  it('refuses an id that is not stored for the account, without calling the provider', async () => {
    const { textReaderFor, readMessageText } = readerReturning();
    const { service } = setupWithReader(account(), [message('m1')], textReaderFor);

    await expect(service.messageText(titular, ACCOUNT, 'outro', POLICY, NOW)).rejects.toMatchObject({ code: 'MAIL_MESSAGE_NOT_FOUND' });
    expect(readMessageText).not.toHaveBeenCalled();
  });

  it('answers not found for an account the actor may not read, without calling the provider', async () => {
    const { textReaderFor, readMessageText } = readerReturning();
    const { service } = setupWithReader(null, [message('m1')], textReaderFor);

    await expect(service.messageText(titular, ACCOUNT, 'm1', POLICY, NOW)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    expect(readMessageText).not.toHaveBeenCalled();
  });
});
