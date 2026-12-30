import { describe, expect, it } from 'vitest';
import { GmailMetadataMappingError, mapGmailMessageMetadata, type GmailMessageResource } from './gmail-metadata-mapper';

/** Synthetic Gmail resource only: no real sender, subject or mailbox is used (ADR-0055, point 6). */
const resource = (overrides: Partial<GmailMessageResource> = {}): GmailMessageResource => ({
  id: 'msg-synthetic-1',
  internalDate: '1763596800000',
  sizeEstimate: 2048,
  payload: {
    headers: [
      { name: 'From', value: 'Loja Sintética <loja@example.test>' },
      { name: 'Subject', value: 'Assunto sintético' },
    ],
  },
  ...overrides,
});

describe('mapGmailMessageMetadata (ADR-0055, point 6)', () => {
  it('maps a synthetic Gmail resource to the metadata the application keeps', () => {
    const mapped = mapGmailMessageMetadata(resource());

    expect(mapped).toEqual({
      providerMessageId: 'msg-synthetic-1',
      sender: 'loja@example.test',
      subject: 'Assunto sintético',
      receivedAt: new Date('2025-11-20T00:00:00.000Z'),
      sizeBytes: 2048,
      hasAttachments: false,
      attachmentBytes: 0,
      listUnsubscribe: null,
      listUnsubscribePost: false,
    });
  });

  it('matches header names case-insensitively', () => {
    const mapped = mapGmailMessageMetadata(
      resource({
        payload: {
          headers: [
            { name: 'from', value: 'news@example.test' },
            { name: 'SUBJECT', value: 'Boletim' },
            { name: 'list-unsubscribe', value: '<mailto:unsub@example.test>' },
          ],
        },
      }),
    );

    expect(mapped.sender).toBe('news@example.test');
    expect(mapped.subject).toBe('Boletim');
    expect(mapped.listUnsubscribe).toBe('<mailto:unsub@example.test>');
  });

  it('keeps only the lower-cased address of the sender', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [{ name: 'From', value: '  Ana <ANA@Example.TEST> ' }] } }));

    expect(mapped.sender).toBe('ana@example.test');
  });

  it('accepts a bare address without display name', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [{ name: 'From', value: 'bare@example.test' }] } }));

    expect(mapped.sender).toBe('bare@example.test');
  });

  it('uses empty strings for a missing From or Subject header', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [] } }));

    expect(mapped.sender).toBe('');
    expect(mapped.subject).toBe('');
  });

  it('treats a blank List-Unsubscribe header as absent', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [{ name: 'List-Unsubscribe', value: '   ' }] } }));

    expect(mapped.listUnsubscribe).toBeNull();
  });

  it('detects attachments from named parts and sums their sizes', () => {
    const mapped = mapGmailMessageMetadata(
      resource({
        payload: {
          headers: [],
          parts: [
            { filename: 'contrato-sintetico.pdf', body: { size: 3_000_000 } },
            { filename: 'foto-sintetica.jpg', body: { size: 1_500_000 } },
            { filename: '', body: { size: 999 } },
          ],
        },
      }),
    );

    expect(mapped.hasAttachments).toBe(true);
    expect(mapped.attachmentBytes).toBe(4_500_000);
  });

  it('does not count body parts without a filename as attachments', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [], parts: [{ body: { size: 800 } }] } }));

    expect(mapped.hasAttachments).toBe(false);
    expect(mapped.attachmentBytes).toBe(0);
  });

  it('counts a named attachment without a reported size as zero bytes and tolerates a missing payload', () => {
    const withoutSize = mapGmailMessageMetadata(resource({ payload: { headers: [], parts: [{ filename: 'sem-tamanho-sintetico.bin' }] } }));
    const withoutPayload = mapGmailMessageMetadata(resource({ payload: undefined }));

    expect(withoutSize.hasAttachments).toBe(true);
    expect(withoutSize.attachmentBytes).toBe(0);
    expect(withoutPayload.sender).toBe('');
    expect(withoutPayload.hasAttachments).toBe(false);
  });

  it('rejects a resource without a usable id', () => {
    expect(() => mapGmailMessageMetadata(resource({ id: '   ' }))).toThrow(GmailMetadataMappingError);
  });

  it('rejects an internalDate that is not a non-negative integer of milliseconds', () => {
    expect(() => mapGmailMessageMetadata(resource({ internalDate: 'ontem' }))).toThrow(GmailMetadataMappingError);
    expect(() => mapGmailMessageMetadata(resource({ internalDate: '-1' }))).toThrow(GmailMetadataMappingError);
  });

  it('rejects a negative or fractional sizeEstimate', () => {
    expect(() => mapGmailMessageMetadata(resource({ sizeEstimate: -1 }))).toThrow(GmailMetadataMappingError);
    expect(() => mapGmailMessageMetadata(resource({ sizeEstimate: 1.5 }))).toThrow(GmailMetadataMappingError);
  });
});

describe('mapGmailMessageMetadata with real-life shapes', () => {
  it('counts attachments inside nested parts and a message that is itself one file', () => {
    const nested = mapGmailMessageMetadata(
      resource({
        payload: {
          parts: [
            { filename: '', parts: [{ filename: 'fatura.pdf', body: { size: 1000 } }] },
            { filename: 'foto.jpg', body: { size: 500 } },
          ],
        },
      }),
    );
    expect(nested).toMatchObject({ hasAttachments: true, attachmentBytes: 1500 });

    const single = mapGmailMessageMetadata(resource({ payload: { filename: 'extrato.pdf', body: { size: 700 } } }));
    expect(single).toMatchObject({ hasAttachments: true, attachmentBytes: 700 });
  });

  it('truncates the subject and drops NUL, which PostgreSQL cannot store', () => {
    const mapped = mapGmailMessageMetadata(resource({ payload: { headers: [{ name: 'Subject', value: `a\0b${'c'.repeat(500)}` }] } }));

    expect(mapped.subject).toHaveLength(200);
    expect(mapped.subject.startsWith('abc')).toBe(true);
  });
});

describe('sender address', () => {
  const sender = (from: string) =>
    mapGmailMessageMetadata({ id: '1', internalDate: '1', sizeEstimate: 1, payload: { headers: [{ name: 'From', value: from }] } }).sender;

  it.each([
    ['"x <aviso@banco.pt>" <spam@evil.com>', 'spam@evil.com'],
    ['"Silva, Ana" <Ana@x.pt>', 'ana@x.pt'],
    ['(<aviso@banco.pt>) spam@evil.com', 'spam@evil.com'],
    ['a@x.pt, b@y.pt', 'a@x.pt'],
    ['a@x.pt (Ana (casa))', 'a@x.pt'],
    ['"escapado \\" <a@banco.pt>" <spam@evil.com>', 'spam@evil.com'],
    ['Ana Silva', 'ana silva'],
  ])('takes the mailbox of %j, never an address inside a name or a comment', (from, expected) => {
    expect(sender(from)).toBe(expected);
  });
});
