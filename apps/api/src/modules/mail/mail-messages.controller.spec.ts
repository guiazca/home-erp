import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseCleanupQuery, parseMessagesQuery, parseSenderParam } from './mail-messages.controller';

describe('parseMessagesQuery', () => {
  it.each(['2026-02-31', '2026-13-01', '10/12/2026', '2026', 'ontem'])('refuses the date %s instead of rolling it over', (value) => {
    expect(() => parseMessagesQuery({ receivedFrom: value })).toThrow(BadRequestException);
    expect(() => parseMessagesQuery({ receivedTo: value })).toThrow(BadRequestException);
  });

  it('reads a day as the whole day: from its first instant to its last', () => {
    const { query } = parseMessagesQuery({ receivedFrom: '2026-12-10', receivedTo: '2026-12-10' });
    expect(query.receivedFrom).toEqual(new Date('2026-12-10T00:00:00.000Z'));
    expect(query.receivedTo).toEqual(new Date('2026-12-10T23:59:59.999Z'));
  });

  // ?text=a&text=b reaches the handler as an array.
  it('refuses a repeated parameter instead of failing inside the search', () => {
    expect(() => parseMessagesQuery({ text: ['a', 'b'] as unknown as string })).toThrow(BadRequestException);
  });
});

describe('parseCleanupQuery (ADR-0055, cleanup rules)', () => {
  it('reads a comma-separated list of senders, trimmed, and drops empty entries', () => {
    const { selection } = parseCleanupQuery({ senders: ' a@x.test , ,b@x.test ' });
    expect(selection.senders).toEqual(['a@x.test', 'b@x.test']);
  });

  it('gives no criteria when the request has none', () => {
    const { selection } = parseCleanupQuery({});
    expect(selection.senders).toBeUndefined();
    expect(selection.olderThanDays).toBeUndefined();
    expect(selection.onlyLargeAttachments).toBeUndefined();
  });

  it('refuses unknown or out-of-range values with the query message code', () => {
    expect(() => parseCleanupQuery({ olderThanDays: '0' })).toThrow(BadRequestException);
    expect(() => parseCleanupQuery({ onlyLargeAttachments: 'sim' })).toThrow(BadRequestException);
    expect(() => parseCleanupQuery({ senders: 'a@x.test,'.repeat(60) })).toThrow(BadRequestException);
  });
});

describe('parseSenderParam (ADR-0055, subscription cancellation preview)', () => {
  it('reads one trimmed sender', () => {
    expect(parseSenderParam('  news@example.test ')).toBe('news@example.test');
  });

  it.each([undefined, '', '   ', ['a', 'b'], 'x'.repeat(321)])('refuses the sender %j', (value) => {
    expect(() => parseSenderParam(value)).toThrow(BadRequestException);
  });
});
