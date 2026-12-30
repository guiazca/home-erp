import { describe, expect, it, vi } from 'vitest';
import type { UnsubscribePreviewFacts, UnsubscribeConfirmation } from '../domain/mail-unsubscribe';
import { MailProviderError } from '../domain/mail-provider';
import type { MailAccountRecord } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
import { MailUnsubscribeService, type MailUnsubscribeDeps, type UnsubscribeRequester } from './mail-unsubscribe.service';

/** Synthetic identifiers and metadata only (ADR-0055). No real mailbox and no real sender is used. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const HOLDER = '44444444-4444-4444-8444-444444444444';
const OTHER_PERSON = '55555555-5555-4555-8555-555555555555';
const NOW = new Date('2026-12-29T00:00:00Z');
const SENDER = 'news@shop.test';
const STORED_URL = 'https://shop.test/unsubscribe?token=synthetic-token';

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

const titular = { householdId: HOUSE_A, role: 'MEMBER', personId: HOLDER, userId: 'u1' };
const ownerWithoutFlag = { householdId: HOUSE_A, role: 'OWNER', personId: OTHER_PERSON, userId: 'u2' };

const preview = (overrides: Partial<UnsubscribePreviewFacts> = {}): UnsubscribePreviewFacts => ({
  sender: SENDER,
  basedOnMessageCount: 3,
  target: { kind: 'https', url: STORED_URL, oneClick: true },
  ...overrides,
});

const confirmation: UnsubscribeConfirmation = { sender: SENDER, basedOnMessageCount: 3, host: 'shop.test' };

const setup = (
  options: {
    record?: MailAccountRecord | null;
    facts?: UnsubscribePreviewFacts;
    requester?: UnsubscribeRequester | null;
    mailbox?: null;
  } = {},
) => {
  const record = options.record === undefined ? account() : options.record;
  const request = vi.fn<(url: string) => Promise<{ status: number }>>().mockResolvedValue({ status: 200 });
  const requester = options.requester === undefined ? { request } : options.requester;
  const sendMessage = vi.fn<(message: object) => Promise<void>>().mockResolvedValue(undefined);
  const unsubscribePreview = vi.fn().mockResolvedValue(options.facts ?? preview());
  const recordUnsubscribe = vi.fn().mockResolvedValue(undefined);
  const deps: MailUnsubscribeDeps = {
    accounts: { findById: vi.fn().mockResolvedValue(record) },
    messages: { unsubscribePreview },
    requesterFor: () => requester,
    messageSenderFor: () => (options.mailbox === null ? null : { sendMessage }),
    audit: { recordUnsubscribe },
    now: () => NOW,
  };
  return { service: new MailUnsubscribeService(deps), request, sendMessage, unsubscribePreview, recordUnsubscribe };
};

describe('MailUnsubscribeService.execute', () => {
  it('requests the link stored in the metadata, never one sent by the client, and audits only the fact', async () => {
    const { service, request, recordUnsubscribe } = setup();

    const result = await service.execute(titular, ACCOUNT, SENDER, confirmation);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(STORED_URL);
    expect(result).toEqual({ requested: true, method: 'ONE_CLICK' });
    expect(recordUnsubscribe).toHaveBeenCalledWith({
      householdId: HOUSE_A,
      accountId: ACCOUNT,
      actorUserId: 'u1',
      method: 'ONE_CLICK',
      occurredAt: NOW,
    });
    const audited = JSON.stringify(recordUnsubscribe.mock.calls[0]);
    expect(audited).not.toContain(SENDER);
    expect(audited).not.toContain('synthetic-token');
  });

  it('is unavailable without a requester, and then calls nothing', async () => {
    const { service, request, recordUnsubscribe } = setup({ requester: null });

    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({ code: 'MAIL_UNSUBSCRIBE_UNAVAILABLE' });
    expect(request).not.toHaveBeenCalled();
    expect(recordUnsubscribe).not.toHaveBeenCalled();
  });

  it('answers not found to someone who may not manage the account, and calls nothing', async () => {
    const { service, request } = setup();

    await expect(service.execute(ownerWithoutFlag, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({
      code: 'MAIL_ACCOUNT_NOT_FOUND',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('answers not found when the account belongs to another household', async () => {
    const { service, request } = setup({ record: null });

    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses a confirmation that no longer matches the preview, and requests nothing', async () => {
    const { service, request } = setup();

    await expect(service.execute(titular, ACCOUNT, SENDER, { ...confirmation, basedOnMessageCount: 9 })).rejects.toMatchObject({
      code: 'MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses a sender without an https link', async () => {
    const { service, request } = setup({ facts: preview({ target: { kind: 'none', reason: 'no-header' } }) });

    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({
      code: 'MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('reports a provider error status as failed and audits nothing', async () => {
    const { service, recordUnsubscribe } = setup({
      requester: { request: vi.fn().mockResolvedValue({ status: 500 }) },
    });

    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toBeInstanceOf(MailAccountsError);
    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({ code: 'MAIL_UNSUBSCRIBE_FAILED' });
    expect(recordUnsubscribe).not.toHaveBeenCalled();
  });

  it('fails without leaking the link when the request throws', async () => {
    const { service, recordUnsubscribe } = setup({
      requester: { request: vi.fn().mockRejectedValue(new Error(`timeout at ${STORED_URL}`)) },
    });

    const error = await service.execute(titular, ACCOUNT, SENDER, confirmation).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'MAIL_UNSUBSCRIBE_FAILED' });
    expect(String((error as Error).message)).not.toContain('synthetic-token');
    expect(recordUnsubscribe).not.toHaveBeenCalled();
  });
});

describe('MailUnsubscribeService and one-click (RFC 8058)', () => {
  it('sends nothing for a sender that does not offer one-click', async () => {
    const { service, request } = setup({ facts: preview({ target: { kind: 'https', url: STORED_URL, oneClick: false } }) });
    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({ code: 'MAIL_UNSUBSCRIBE_NOT_ONE_CLICK' });
    expect(request).not.toHaveBeenCalled();
  });

  it('takes a redirect as a request that was not accepted', async () => {
    const { service, recordUnsubscribe } = setup({ requester: { request: () => Promise.resolve({ status: 302 }) } });
    await expect(service.execute(titular, ACCOUNT, SENDER, confirmation)).rejects.toMatchObject({ code: 'MAIL_UNSUBSCRIBE_FAILED' });
    expect(recordUnsubscribe).not.toHaveBeenCalled();
  });
});

describe('MailUnsubscribeService by e-mail (ADR-0055, emenda de 30/12/2026)', () => {
  const facts = preview({ target: { kind: 'mailto', address: 'leave@shop.test', subject: 'stop 42', body: null, pageUrl: null } });
  const confirmed: UnsubscribeConfirmation = { sender: SENDER, basedOnMessageCount: 3, address: 'leave@shop.test' };

  it('sends the one stored message, says which method it used and audits no address', async () => {
    const { service, request, sendMessage, recordUnsubscribe } = setup({ facts });

    await expect(service.execute(titular, ACCOUNT, SENDER, confirmed)).resolves.toEqual({ requested: true, method: 'EMAIL' });

    expect(sendMessage.mock.calls).toEqual([[{ to: 'leave@shop.test', subject: 'stop 42', body: 'unsubscribe' }]]);
    expect(request).not.toHaveBeenCalled();
    expect(recordUnsubscribe).toHaveBeenCalledWith(expect.objectContaining({ method: 'EMAIL' }));
    expect(JSON.stringify(recordUnsubscribe.mock.calls)).not.toContain('shop.test');
  });

  it('sends nothing to an address the user did not confirm, or for someone who may not manage the account', async () => {
    const { service, sendMessage } = setup({ facts });
    await expect(service.execute(titular, ACCOUNT, SENDER, { ...confirmed, address: 'x@evil.test' })).rejects.toMatchObject({
      code: 'MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH',
    });
    await expect(service.execute(ownerWithoutFlag, ACCOUNT, SENDER, confirmed)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('sends nothing while the feature is off, or without a mailbox to send from', async () => {
    const off = setup({ facts, requester: null });
    await expect(off.service.execute(titular, ACCOUNT, SENDER, confirmed)).rejects.toMatchObject({ code: 'MAIL_UNSUBSCRIBE_UNAVAILABLE' });
    expect(off.sendMessage).not.toHaveBeenCalled();
    const none = setup({ facts, mailbox: null });
    await expect(none.service.execute(titular, ACCOUNT, SENDER, confirmed)).rejects.toMatchObject({ code: 'MAIL_PROVIDER_UNAVAILABLE' });
  });

  it.each([
    ['unauthorized', 'MAIL_GMAIL_RECONNECT'],
    ['rate-limited', 'MAIL_PROVIDER_FAILED'],
    ['failed', 'MAIL_UNSUBSCRIBE_FAILED'],
  ] as const)('answers a provider failure (%s) with %s and audits nothing', async (failure, code) => {
    const { service, sendMessage, recordUnsubscribe } = setup({ facts });
    sendMessage.mockRejectedValue(new MailProviderError('gmail', failure));
    await expect(service.execute(titular, ACCOUNT, SENDER, confirmed)).rejects.toMatchObject({ code });
    expect(recordUnsubscribe).not.toHaveBeenCalled();
  });
});
