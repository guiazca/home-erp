import { describe, expect, it } from 'vitest';
import { buildPlainTextMessage } from './plain-text-message';

const decodeWords = (value: string): string =>
  value
    .split('\r\n ')
    .map((word) => Buffer.from(/^=\?UTF-8\?B\?(.*)\?=$/.exec(word)?.[1] ?? '', 'base64').toString('utf8'))
    .join('');

describe('buildPlainTextMessage', () => {
  it('writes one recipient, the subject and the body, with CRLF lines', () => {
    const message = buildPlainTextMessage({ to: 'leave@shop.test', subject: 'stop', body: 'olá\nid=1' });
    const [head = '', body = ''] = message.split('\r\n\r\n');
    expect(head.split('\r\n').slice(0, 2)).toEqual(['To: leave@shop.test', 'Subject: stop']);
    expect(Buffer.from(body, 'base64').toString('utf8')).toBe('olá\r\nid=1');
  });

  it('encodes a subject outside ASCII in short words that decode to the same text', () => {
    const subject = 'Não quero receber 📧 '.repeat(8).trim();
    const message = buildPlainTextMessage({ to: 'leave@shop.test', subject, body: 'x' });
    const encoded = /Subject: ([\s\S]*?)\r\nMIME/.exec(message)?.[1] ?? '';
    expect(encoded.split('\r\n ').every((word) => word.length <= 75)).toBe(true);
    expect(decodeWords(encoded)).toBe(subject);
  });

  it('refuses a line break in a header', () => {
    expect(() => buildPlainTextMessage({ to: 'a@x.test\r\nBcc: b@x.test', subject: 's', body: '' })).toThrow();
    expect(() => buildPlainTextMessage({ to: 'a@x.test', subject: 's\nBcc: b@x.test', body: '' })).toThrow();
  });
});
