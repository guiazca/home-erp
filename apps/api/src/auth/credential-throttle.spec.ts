import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_LIMIT, ADDRESS_LIMIT, CredentialThrottle } from './credential-throttle';

const tryBegin = (t: CredentialThrottle, ip: string, key: string, now = 1000) => {
  try {
    return t.begin(ip, key, now);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    return null;
  }
};
const failures = (t: CredentialThrottle, ip: string, keys: string[], now = 1000) =>
  keys.filter((k) => tryBegin(t, ip, k, now) !== null).length;

describe('CredentialThrottle (decision S1-B)', () => {
  it('keeps the limits the owner chose', () => {
    expect([ACCOUNT_LIMIT, ADDRESS_LIMIT]).toEqual([8, 30]);
  });

  it('one account from one address: eight failures', () => {
    expect(failures(new CredentialThrottle(), 'a', Array<string>(40).fill('login|x'))).toBe(8);
  });

  it('one password tried over many e-mails from one address: thirty failures', () => {
    const t = new CredentialThrottle();
    expect(failures(t, 'a', Array.from({ length: 100 }, (_, i) => `login|u${i}`))).toBe(30);
    // Everything that checks a secret shares the address limit.
    expect([tryBegin(t, 'a', 'invite'), tryBegin(t, 'a', 'reset'), tryBegin(t, 'a', 'password|u1')]).toEqual([null, null, null]);
    // Other addresses are not affected.
    expect(tryBegin(t, 'b', 'login|u1')).not.toBeNull();
  });

  it('refused requests are not counted, so the block ends ten minutes after the failures', () => {
    const t = new CredentialThrottle();
    failures(t, 'a', Array.from({ length: 200 }, (_, i) => `login|u${i}`), 1000);
    expect(tryBegin(t, 'a', 'login|late', 1000 + 10 * 60_000 - 1)).toBeNull();
    expect(tryBegin(t, 'a', 'login|late', 1000 + 10 * 60_000)).not.toBeNull();
  });

  it('a success clears that account but does not reset the address count', () => {
    const t = new CredentialThrottle();
    failures(t, 'a', Array.from({ length: 29 }, (_, i) => `login|u${i}`));
    for (let i = 0; i < 5; i++) tryBegin(t, 'a', 'login|own')!.succeeded();
    // Still exactly one failure left for the address.
    expect(failures(t, 'a', ['login|v1', 'login|v2'])).toBe(1);
  });

  it('successful use alone never blocks anyone', () => {
    const t = new CredentialThrottle();
    for (let i = 0; i < 500; i++) tryBegin(t, 'a', 'login|own')!.succeeded();
    expect(tryBegin(t, 'a', 'login|own')).not.toBeNull();
  });

  it('settling an attempt twice changes nothing more', () => {
    const t = new CredentialThrottle();
    failures(t, 'a', Array.from({ length: 10 }, (_, i) => `login|u${i}`));
    const attempt = tryBegin(t, 'a', 'login|own')!;
    attempt.cancelled();
    attempt.cancelled();
    attempt.succeeded();
    expect(failures(t, 'a', Array.from({ length: 40 }, (_, i) => `login|w${i}`))).toBe(20);
  });

  it('a flood of other keys frees neither a blocked account nor a blocked address', () => {
    const t = new CredentialThrottle();
    failures(t, 'victim', Array<string>(8).fill('login|owner'));
    failures(t, 'attacker', Array.from({ length: 30 }, (_, i) => `login|u${i}`));
    for (let i = 0; i < 12_000; i++) tryBegin(t, `ip${i}`, 'login|noise');
    expect([tryBegin(t, 'victim', 'login|owner'), tryBegin(t, 'attacker', 'login|fresh')]).toEqual([null, null]);
  });
});
