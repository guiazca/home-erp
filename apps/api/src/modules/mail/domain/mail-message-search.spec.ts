import { describe, expect, it } from 'vitest';
import { type MailMessageMetadata, type MailPolicy } from './mail-classification';
import { searchMessages, type MessageSearchQuery } from './mail-message-search';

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

const ids = (messages: MailMessageMetadata[]): string[] => messages.map((m) => m.providerMessageId);

const MESSAGES: MailMessageMetadata[] = [
  message({ providerMessageId: 'a', sender: 'Loja <shop@example.test>', subject: 'Fatura de novembro' }),
  message({
    providerMessageId: 'b',
    sender: 'news@example.test',
    subject: 'Boletim semanal',
    listUnsubscribe: '<https://example.test/unsub>',
    receivedAt: new Date('2024-01-10T00:00:00Z'),
  }),
  message({
    providerMessageId: 'c',
    sender: 'banco@example.test',
    subject: 'Extrato anexo',
    hasAttachments: true,
    attachmentBytes: 20 * 1024 * 1024,
    sizeBytes: 21 * 1024 * 1024,
  }),
];

describe('searchMessages (ADR-0055, query and organise metadata only)', () => {
  it('returns every message when the query is empty', () => {
    expect(ids(searchMessages(MESSAGES, {}, NOW, POLICY))).toEqual(['a', 'c', 'b']);
  });

  it('matches text in the sender or subject, case-insensitively', () => {
    expect(ids(searchMessages(MESSAGES, { text: 'FATURA' }, NOW, POLICY))).toEqual(['a']);
    expect(ids(searchMessages(MESSAGES, { text: 'shop@example' }, NOW, POLICY))).toEqual(['a']);
  });

  it('ignores surrounding whitespace in the text query', () => {
    expect(ids(searchMessages(MESSAGES, { text: '  boletim  ' }, NOW, POLICY))).toEqual(['b']);
  });

  it('treats a blank text query as no filter', () => {
    expect(ids(searchMessages(MESSAGES, { text: '   ' }, NOW, POLICY))).toEqual(['a', 'c', 'b']);
  });

  it('filters subscriptions only when asked', () => {
    const query: MessageSearchQuery = { onlySubscriptions: true };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['b']);
  });

  it('filters old messages only when asked', () => {
    const query: MessageSearchQuery = { onlyOld: true };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['b']);
  });

  it('filters large attachments only when asked', () => {
    const query: MessageSearchQuery = { onlyLargeAttachments: true };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['c']);
  });

  it('filters by a received-date range, both bounds inclusive', () => {
    const query: MessageSearchQuery = {
      receivedFrom: new Date('2026-11-01T00:00:00Z'),
      receivedTo: new Date('2026-11-30T23:59:59Z'),
    };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['a', 'c']);
  });

  it('filters by a minimum message size', () => {
    const query: MessageSearchQuery = { minSizeBytes: 1024 * 1024 };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['c']);
  });

  it('combines filters with AND', () => {
    const query: MessageSearchQuery = { text: 'example', onlyOld: true, onlySubscriptions: true };
    expect(ids(searchMessages(MESSAGES, query, NOW, POLICY))).toEqual(['b']);
  });

  it('sorts by received date, newest first, with the provider id as a stable tie-break', () => {
    const sameDay = [
      message({ providerMessageId: 'z', receivedAt: new Date('2026-11-20T00:00:00Z') }),
      message({ providerMessageId: 'y', receivedAt: new Date('2026-11-20T00:00:00Z') }),
      message({ providerMessageId: 'x', receivedAt: new Date('2026-11-21T00:00:00Z') }),
    ];
    expect(ids(searchMessages(sameDay, {}, NOW, POLICY))).toEqual(['x', 'y', 'z']);
  });

  it('does not change the input array', () => {
    const copy = [...MESSAGES];
    searchMessages(MESSAGES, { text: 'a' }, NOW, POLICY);
    expect(MESSAGES).toEqual(copy);
  });

  it('rejects a received-from bound later than the received-to bound', () => {
    expect(() =>
      searchMessages(
        MESSAGES,
        { receivedFrom: new Date('2026-12-02T00:00:00Z'), receivedTo: new Date('2026-12-01T00:00:00Z') },
        NOW,
        POLICY,
      ),
    ).toThrow(RangeError);
  });

  it('rejects a negative minimum size', () => {
    expect(() => searchMessages(MESSAGES, { minSizeBytes: -1 }, NOW, POLICY)).toThrow(RangeError);
  });
});
