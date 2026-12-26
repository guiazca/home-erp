import { describe, expect, it } from 'vitest';
import { classifyMessage, groupSubscriptions, type MailMessageMetadata, type MailPolicy } from './mail-classification';

/** Synthetic metadata only: no real sender, subject or mailbox is used (ADR-0055, point 6). */
const NOW = new Date('2026-12-01T00:00:00Z');
const POLICY: MailPolicy = { oldAfterDays: 365, largeAttachmentBytes: 10 * 1024 * 1024 };

const message = (overrides: Partial<MailMessageMetadata> = {}): MailMessageMetadata => ({
  providerMessageId: 'msg-synthetic-1',
  sender: 'sender@example.test',
  subject: 'Assunto sintético',
  receivedAt: new Date('2026-11-20T00:00:00Z'),
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
  ...overrides,
});

describe('classifyMessage (ADR-0055, point 4 and 6)', () => {
  it('marks a message with a List-Unsubscribe header as a newsletter or subscription', () => {
    const result = classifyMessage(message({ listUnsubscribe: '<mailto:unsub@example.test>' }), NOW, POLICY);
    expect(result.isSubscription).toBe(true);
  });

  it('does not mark a plain message as a subscription when the header is missing or blank', () => {
    expect(classifyMessage(message({ listUnsubscribe: null }), NOW, POLICY).isSubscription).toBe(false);
    expect(classifyMessage(message({ listUnsubscribe: '   ' }), NOW, POLICY).isSubscription).toBe(false);
  });

  it('marks a message older than the policy threshold as old', () => {
    const old = message({ receivedAt: new Date('2025-06-01T00:00:00Z') });
    expect(classifyMessage(old, NOW, POLICY).isOld).toBe(true);
  });

  it('does not mark a message younger than the threshold, or exactly at it, as old', () => {
    const recent = message({ receivedAt: new Date('2026-11-20T00:00:00Z') });
    const exact = message({ receivedAt: new Date(NOW.getTime() - 365 * 24 * 60 * 60 * 1000) });
    expect(classifyMessage(recent, NOW, POLICY).isOld).toBe(false);
    expect(classifyMessage(exact, NOW, POLICY).isOld).toBe(false);
  });

  it('marks a message whose attachments reach the large-attachment threshold', () => {
    const big = message({ hasAttachments: true, attachmentBytes: 10 * 1024 * 1024 });
    expect(classifyMessage(big, NOW, POLICY).hasLargeAttachment).toBe(true);
  });

  it('does not mark small attachments or messages without attachments as large', () => {
    const small = message({ hasAttachments: true, attachmentBytes: 1024 });
    const none = message({ hasAttachments: false, attachmentBytes: 0 });
    expect(classifyMessage(small, NOW, POLICY).hasLargeAttachment).toBe(false);
    expect(classifyMessage(none, NOW, POLICY).hasLargeAttachment).toBe(false);
  });

  it('never returns a body or attachment content, only the flags and sizes', () => {
    const result = classifyMessage(message(), NOW, POLICY);
    expect(Object.keys(result).sort()).toEqual(['hasLargeAttachment', 'isOld', 'isSubscription', 'providerMessageId'].sort());
  });
});

describe('groupSubscriptions (ADR-0055, point 4)', () => {
  it('groups subscription messages by sender with count and total size, largest first', () => {
    const messages = [
      message({ providerMessageId: 'a', sender: 'news@example.test', sizeBytes: 100, listUnsubscribe: '<mailto:u@x.test>' }),
      message({ providerMessageId: 'b', sender: 'news@example.test', sizeBytes: 300, listUnsubscribe: '<mailto:u@x.test>' }),
      message({ providerMessageId: 'c', sender: 'promo@example.test', sizeBytes: 50, listUnsubscribe: '<mailto:p@x.test>' }),
      message({ providerMessageId: 'd', sender: 'friend@example.test', sizeBytes: 999, listUnsubscribe: null }),
    ];

    const groups = groupSubscriptions(messages);

    expect(groups).toEqual([
      {
        sender: 'news@example.test',
        messageCount: 2,
        totalBytes: 400,
        providerMessageIds: ['a', 'b'],
        unsubscribeHeader: '<mailto:u@x.test>',
      },
      { sender: 'promo@example.test', messageCount: 1, totalBytes: 50, providerMessageIds: ['c'], unsubscribeHeader: '<mailto:p@x.test>' },
    ]);
  });

  it('returns an empty list when there are no subscriptions', () => {
    expect(groupSubscriptions([message()])).toEqual([]);
  });

  it('does not copy a body or attachment content from the input into the result or the groups', () => {
    const SENTINEL = 'CONTEUDO-SENTINELA-NAO-COPIAR';
    // Extra fields a caller must never be able to leak through the classifier (senior review L03-27).
    const withContent = {
      ...message({ listUnsubscribe: '<mailto:unsub@example.test>' }),
      body: SENTINEL,
      attachmentContent: SENTINEL,
    } as MailMessageMetadata;

    expect(JSON.stringify(classifyMessage(withContent, NOW, POLICY))).not.toContain(SENTINEL);
    expect(JSON.stringify(groupSubscriptions([withContent]))).not.toContain(SENTINEL);
  });
});

describe('classifyMessage invalid dates (L03-26)', () => {
  it('rejects an invalid received date instead of silently classifying it as not old', () => {
    const invalid = message({ receivedAt: new Date('not-a-date') });
    expect(() => classifyMessage(invalid, NOW, POLICY)).toThrow(RangeError);
  });
});

describe('groupSubscriptions sender normalisation (L03-25)', () => {
  it('groups case and display-name variants of the same address together', () => {
    const messages = [
      message({ providerMessageId: 'a', sender: 'News@Example.test', sizeBytes: 100, listUnsubscribe: '<mailto:u@x.test>' }),
      message({ providerMessageId: 'b', sender: 'Loja <news@example.test>', sizeBytes: 200, listUnsubscribe: '<mailto:u@x.test>' }),
      message({ providerMessageId: 'c', sender: 'news@example.test', sizeBytes: 300, listUnsubscribe: '<mailto:u@x.test>' }),
    ];
    const groups = groupSubscriptions(messages);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ sender: 'news@example.test', messageCount: 3, totalBytes: 600 });
  });
});
