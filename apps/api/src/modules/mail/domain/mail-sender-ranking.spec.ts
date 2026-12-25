import { describe, expect, it } from 'vitest';
import { type MailMessageMetadata, type MailPolicy } from './mail-classification';
import { rankSenders } from './mail-sender-ranking';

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

describe('rankSenders (ADR-0055, cleanup ranking by volume and size)', () => {
  it('returns an empty ranking when there are no messages', () => {
    expect(rankSenders([], NOW, POLICY)).toEqual([]);
  });

  it('groups messages by sender and sums count and bytes', () => {
    const ranking = rankSenders(
      [
        message({ providerMessageId: 'a', sender: 'shop@example.test', sizeBytes: 1000 }),
        message({ providerMessageId: 'b', sender: 'shop@example.test', sizeBytes: 500 }),
        message({ providerMessageId: 'c', sender: 'bank@example.test', sizeBytes: 300 }),
      ],
      NOW,
      POLICY,
    );

    expect(ranking).toEqual([
      expect.objectContaining({
        sender: 'shop@example.test',
        messageCount: 2,
        totalBytes: 1500,
        providerMessageIds: ['a', 'b'],
      }),
      expect.objectContaining({
        sender: 'bank@example.test',
        messageCount: 1,
        totalBytes: 300,
        providerMessageIds: ['c'],
      }),
    ]);
  });

  it('sorts by total bytes first, then by message count, then by sender for a stable order', () => {
    const ranking = rankSenders(
      [
        message({ providerMessageId: '1', sender: 'b@example.test', sizeBytes: 100 }),
        message({ providerMessageId: '2', sender: 'a@example.test', sizeBytes: 100 }),
        message({ providerMessageId: '3', sender: 'c@example.test', sizeBytes: 900 }),
        message({ providerMessageId: '4', sender: 'd@example.test', sizeBytes: 50 }),
        message({ providerMessageId: '5', sender: 'd@example.test', sizeBytes: 50 }),
      ],
      NOW,
      POLICY,
    );

    expect(ranking.map((group) => group.sender)).toEqual(['c@example.test', 'd@example.test', 'a@example.test', 'b@example.test']);
  });

  it('treats sender addresses that differ only by case or surrounding spaces as the same sender', () => {
    const ranking = rankSenders(
      [message({ providerMessageId: '1', sender: 'Shop@Example.test ' }), message({ providerMessageId: '2', sender: 'shop@example.test' })],
      NOW,
      POLICY,
    );

    expect(ranking).toHaveLength(1);
    expect(ranking[0]).toEqual(expect.objectContaining({ sender: 'shop@example.test', messageCount: 2 }));
  });

  it('counts old messages and messages with large attachments per sender', () => {
    const ranking = rankSenders(
      [
        message({
          providerMessageId: '1',
          sender: 'news@example.test',
          receivedAt: new Date('2020-01-01T00:00:00Z'),
        }),
        message({
          providerMessageId: '2',
          sender: 'news@example.test',
          hasAttachments: true,
          attachmentBytes: POLICY.largeAttachmentBytes,
        }),
        message({
          providerMessageId: '3',
          sender: 'news@example.test',
          hasAttachments: true,
          attachmentBytes: 1024,
        }),
      ],
      NOW,
      POLICY,
    );

    expect(ranking[0]).toEqual(expect.objectContaining({ oldCount: 1, largeAttachmentCount: 1 }));
  });

  it('does not depend on the input order', () => {
    const messages = [
      message({ providerMessageId: '1', sender: 'x@example.test', sizeBytes: 10 }),
      message({ providerMessageId: '2', sender: 'y@example.test', sizeBytes: 20 }),
    ];

    expect(rankSenders([...messages].reverse(), NOW, POLICY)).toEqual(rankSenders(messages, NOW, POLICY));
  });
});
