import { describe, expect, it } from 'vitest';
import { chooseUnsubscribeTarget, parseListUnsubscribe } from './unsubscribe-target';

/** Synthetic header values only (ADR-0055, point 6). No real sender or mailbox is used. */
describe('parseListUnsubscribe (RFC 2369 header, no network access)', () => {
  it('extracts every angle-bracketed entry in order', () => {
    expect(parseListUnsubscribe('<https://news.example.test/u/1>, <mailto:unsub@example.test?subject=stop>')).toEqual([
      { kind: 'https', url: 'https://news.example.test/u/1' },
      { kind: 'mailto', address: 'unsub@example.test', subject: 'stop' },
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
  it('prefers a secure https target over mailto', () => {
    const target = chooseUnsubscribeTarget('<mailto:unsub@example.test>, <https://news.example.test/u/1>');
    expect(target).toEqual({ kind: 'https', url: 'https://news.example.test/u/1', oneClick: false });
  });

  it('falls back to a valid mailto target when no https target exists', () => {
    expect(chooseUnsubscribeTarget('<mailto:unsub@example.test>')).toEqual({
      kind: 'mailto',
      address: 'unsub@example.test',
      subject: null,
    });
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

  it('refuses mailto targets without a plausible address', () => {
    expect(chooseUnsubscribeTarget('<mailto:not-an-address>')).toEqual({ kind: 'none', reason: 'no-safe-target' });
  });

  it('returns none for a missing header', () => {
    expect(chooseUnsubscribeTarget(null)).toEqual({ kind: 'none', reason: 'no-header' });
  });
});
