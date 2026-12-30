import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  parseCleanupQuery,
  parseMessagesQuery,
  parseSenderParam,
  parseTrashConfirmation,
  parseUnsubscribeBody,
} from './mail-messages.controller';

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

describe('parseCleanupQuery with message ids (ADR-0055, one message at a time)', () => {
  it('reads the chosen message ids from the query', () => {
    const { selection } = parseCleanupQuery({ ids: 'abc-1,def_2' });
    expect(selection.messageIds).toEqual(['abc-1', 'def_2']);
  });

  it('refuses an id with characters outside the provider format', () => {
    expect(() => parseCleanupQuery({ ids: 'ok,bad id' })).toThrow(BadRequestException);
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

describe('parseTrashConfirmation (ADR-0055, emenda 28/12/2026: the user repeats the previewed count and size)', () => {
  it('accepts the count and size the preview showed', () => {
    expect(parseTrashConfirmation({ messageCount: 3, totalBytes: 4096 })).toEqual({ messageCount: 3, totalBytes: 4096 });
  });

  it.each([
    ['a missing body', undefined],
    ['a body that is not an object', 'confirm'],
    ['a missing count', { totalBytes: 1 }],
    ['a count given as text', { messageCount: '3', totalBytes: 1 }],
    ['a negative count', { messageCount: -1, totalBytes: 1 }],
    ['a fractional size', { messageCount: 1, totalBytes: 1.5 }],
    ['an unsafe size', { messageCount: 1, totalBytes: Number.MAX_SAFE_INTEGER + 1 }],
  ])('refuses %s', (_label, body) => {
    expect(() => parseTrashConfirmation(body)).toThrow();
  });
});

describe('parseUnsubscribeBody (ADR-0055, confirmed cancellation)', () => {
  const valid = { sender: 'news@shop.test', basedOnMessageCount: 3, host: 'shop.test' };

  it('reads the sender, count and host the user confirmed, trimmed', () => {
    expect(parseUnsubscribeBody({ ...valid, sender: ' news@shop.test ', host: ' shop.test ' })).toEqual(valid);
  });

  it.each([
    ['no body', undefined],
    ['an array', []],
    ['a missing sender', { basedOnMessageCount: 3, host: 'shop.test' }],
    ['an empty sender', { ...valid, sender: '  ' }],
    ['a count as text', { ...valid, basedOnMessageCount: '3' }],
    ['a negative count', { ...valid, basedOnMessageCount: -1 }],
    ['a fractional count', { ...valid, basedOnMessageCount: 1.5 }],
    ['a missing host', { sender: 'news@shop.test', basedOnMessageCount: 3 }],
    ['a link instead of a host', { ...valid, host: 'https://shop.test/unsubscribe?token=x' }],
  ])('refuses %s', (_label, body) => {
    expect(() => parseUnsubscribeBody(body)).toThrow(BadRequestException);
  });
});

describe('parseUnsubscribeBody', () => {
  const seen = { sender: 'news@shop.test', basedOnMessageCount: 3 };

  it('reads the host of a link or the address of a message, never both or neither', () => {
    expect(parseUnsubscribeBody({ ...seen, host: 'shop.test' })).toEqual({ ...seen, host: 'shop.test' });
    expect(parseUnsubscribeBody({ ...seen, address: 'leave@shop.test' })).toEqual({ ...seen, address: 'leave@shop.test' });
    for (const body of [
      seen,
      { ...seen, host: 'shop.test', address: 'leave@shop.test' },
      { ...seen, address: 5 },
      { ...seen, address: '' },
    ]) {
      expect(() => parseUnsubscribeBody(body)).toThrow(BadRequestException);
    }
  });
});
