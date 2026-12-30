import { describe, expect, it } from 'vitest';
import { chooseUnsubscribeTarget, parseListUnsubscribe } from './unsubscribe-target';

/** Synthetic header values only (ADR-0055, point 6). No real sender or mailbox is used. */
describe('parseListUnsubscribe (RFC 2369 header, no network access)', () => {
  it('extracts every angle-bracketed entry in order', () => {
    expect(parseListUnsubscribe('<https://news.example.test/u/1>, <mailto:unsub@example.test?subject=stop>')).toEqual([
      { kind: 'https', url: 'https://news.example.test/u/1' },
      { kind: 'mailto', address: 'unsub@example.test', subject: 'stop', body: null },
    ]);
  });

  it('returns no entries for an empty or malformed header', () => {
    expect(parseListUnsubscribe('')).toEqual([]);
    expect(parseListUnsubscribe('https://news.example.test/no-brackets')).toEqual([]);
  });

  it('marks unsupported schemes as rejected with a reason instead of dropping them', () => {
    expect(parseListUnsubscribe('<http://news.example.test/u>')).toEqual([
      { kind: 'rejected', raw: 'http://news.example.test/u', reason: 'insecure-scheme' },
    ]);
    expect(parseListUnsubscribe('<javascript:alert(1)>')).toEqual([
      { kind: 'rejected', raw: 'javascript:alert(1)', reason: 'unsupported-scheme' },
    ]);
  });
});

describe('chooseUnsubscribeTarget (safe cancellation, never follows links)', () => {
  const BOTH = '<mailto:unsub@example.test>, <https://news.example.test/u/1>';

  it('prefers the one-click link, which needs no message from the user', () => {
    expect(chooseUnsubscribeTarget(BOTH, true)).toEqual({ kind: 'https', url: 'https://news.example.test/u/1', oneClick: true });
  });

  it('prefers a message over a page only the person can open, and keeps the page as an alternative', () => {
    expect(chooseUnsubscribeTarget(BOTH)).toEqual({
      kind: 'mailto',
      address: 'unsub@example.test',
      subject: null,
      body: null,
      pageUrl: 'https://news.example.test/u/1',
    });
  });

  it('offers the page when there is nothing else', () => {
    expect(chooseUnsubscribeTarget('<https://news.example.test/u/1>')).toMatchObject({ kind: 'https', oneClick: false });
  });

  it('falls back to a valid mailto target when no https target exists', () => {
    expect(chooseUnsubscribeTarget('<mailto:unsub@example.test>')).toEqual({
      kind: 'mailto',
      address: 'unsub@example.test',
      subject: null,
      body: null,
      pageUrl: null,
    });
  });

  it('keeps the tokens of a mailto exactly: encoded characters are decoded and a plus stays a plus', () => {
    expect(chooseUnsubscribeTarget('<mailto:leave%2Bab@example.test?Subject=un%20sub+x&body=id%3D1%0D%0Aok>')).toMatchObject({
      address: 'leave+ab@example.test',
      subject: 'un sub+x',
      body: 'id=1\r\nok',
    });
  });

  it('never lets a mailto add headers or other recipients', () => {
    const target = chooseUnsubscribeTarget(
      '<mailto:unsub@example.test?subject=stop%0D%0ABcc:%20x@evil.test&cc=y@evil.test&bcc=z@evil.test>',
    );
    expect(target).toEqual({ kind: 'mailto', address: 'unsub@example.test', subject: 'stop Bcc: x@evil.test', body: null, pageUrl: null });
  });

  it.each([
    'a@x.test,b@y.test',
    'a,b@y.test',
    'a@x.test%0D%0ABcc:b@y.test',
    '%22a%22@x.test',
    '%E0%A4%A@x.test',
    `${'a'.repeat(250)}@x.test`,
  ])('refuses a mailto that is not one plain address: %s', (address) => {
    expect(chooseUnsubscribeTarget(`<mailto:${address}>`)).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it('refuses a mailto whose text is too long to be read before confirming', () => {
    expect(chooseUnsubscribeTarget(`<mailto:u@x.test?body=${'a'.repeat(2001)}>`)).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it('refuses https targets that point to local, private or literal-IP hosts', () => {
    expect(chooseUnsubscribeTarget('<https://localhost/u>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
    expect(chooseUnsubscribeTarget('<https://192.168.0.10/u>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
    expect(chooseUnsubscribeTarget('<https://printer.local/u>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it.each(['https://localhost./u', 'https://printer.local./u', 'https://nas.lan./u'])(
    'refuses a local host written with a trailing dot: %s',
    (url) => {
      expect(chooseUnsubscribeTarget(`<${url}>`)).toEqual({ kind: 'none', reason: 'no-safe-target' });
    },
  );

  it('refuses https targets with embedded credentials or excessive length', () => {
    expect(chooseUnsubscribeTarget('<https://user:secret@news.example.test/u>')).toEqual({
      kind: 'none',
      reason: 'no-safe-target',
    });
    const longPath = 'a'.repeat(2100);
    expect(chooseUnsubscribeTarget(`<https://news.example.test/${longPath}>`)).toEqual({
      kind: 'none',
      reason: 'no-safe-target',
    });
  });

  it('ignores a mailto field without a value instead of making one up', () => {
    expect(chooseUnsubscribeTarget('<mailto:unsub@example.test?subjects&body=ok>')).toMatchObject({ subject: null, body: 'ok' });
  });

  it('accepts a subject, a message and a link exactly at the limit, and refuses one character more', () => {
    const none = { kind: 'none', reason: 'no-safe-target' };
    const mailto = (subject: number, body: number) =>
      chooseUnsubscribeTarget(`<mailto:u@example.test?subject=${'s'.repeat(subject)}&body=${'b'.repeat(body)}>`);
    expect(mailto(500, 2000)).toMatchObject({ kind: 'mailto', subject: 's'.repeat(500), body: 'b'.repeat(2000) });
    expect(mailto(501, 1)).toEqual(none);
    expect(mailto(1, 2001)).toEqual(none);

    const link = (length: number) => 'https://news.example.test/'.padEnd(length, 'a');
    expect(chooseUnsubscribeTarget(`<${link(2000)}>`)).toMatchObject({ kind: 'https', url: link(2000) });
    expect(chooseUnsubscribeTarget(`<${link(2001)}>`)).toEqual(none);
  });

  it('refuses a name without a domain, which only a local network answers', () => {
    expect(chooseUnsubscribeTarget('<https://router/u>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it('refuses mailto targets without a plausible address', () => {
    expect(chooseUnsubscribeTarget('<mailto:not-an-address>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it('returns none for a missing header', () => {
    expect(chooseUnsubscribeTarget(null)).toEqual({ kind: 'none', reason: 'no-header' });
  });
});
