import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_LIMIT, ADDRESS_LIMIT, CredentialThrottle } from './credential-throttle';

const tryBegin = async (t: CredentialThrottle, ip: string, key: string, now = 1000) => {
  try {
    return await t.begin(ip, key, now);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    return null;
  }
};
const failures = async (t: CredentialThrottle, ip: string, keys: string[], now = 1000) => {
  let allowed = 0;
  for (const k of keys) if ((await tryBegin(t, ip, k, now)) !== null) allowed++;
  return allowed;
};

describe('CredentialThrottle (decision S1-B)', () => {
  it('keeps the limits the owner chose', () => {
    expect([ACCOUNT_LIMIT, ADDRESS_LIMIT]).toEqual([8, 30]);
  });

  it('one account from one address: eight failures', async () => {
    expect(await failures(new CredentialThrottle(), 'a', Array<string>(40).fill('login|x'))).toBe(8);
  });

  it('one password tried over many e-mails from one address: thirty failures', async () => {
    const t = new CredentialThrottle();
    expect(
      await failures(
        t,
        'a',
        Array.from({ length: 100 }, (_, i) => `login|u${i}`),
      ),
    ).toBe(30);
    // Everything that checks a secret shares the address limit.
    expect([await tryBegin(t, 'a', 'invite'), await tryBegin(t, 'a', 'reset'), await tryBegin(t, 'a', 'password|u1')]).toEqual([
      null,
      null,
      null,
    ]);
    // Other addresses are not affected.
    expect(await tryBegin(t, 'b', 'login|u1')).not.toBeNull();
  });

  it('refused requests are not counted, so the block ends ten minutes after the failures', async () => {
    const t = new CredentialThrottle();
    await failures(
      t,
      'a',
      Array.from({ length: 200 }, (_, i) => `login|u${i}`),
      1000,
    );
    expect(await tryBegin(t, 'a', 'login|late', 1000 + 10 * 60_000 - 1)).toBeNull();
    expect(await tryBegin(t, 'a', 'login|late', 1000 + 10 * 60_000)).not.toBeNull();
  });

  it('a success clears that account but does not reset the address count', async () => {
    const t = new CredentialThrottle();
    await failures(
      t,
      'a',
      Array.from({ length: 29 }, (_, i) => `login|u${i}`),
    );
    for (let i = 0; i < 5; i++) await (await tryBegin(t, 'a', 'login|own'))!.succeeded();
    // Still exactly one failure left for the address.
    expect(await failures(t, 'a', ['login|v1', 'login|v2'])).toBe(1);
  });

  it('successful use alone never blocks anyone', async () => {
    const t = new CredentialThrottle();
    for (let i = 0; i < 500; i++) await (await tryBegin(t, 'a', 'login|own'))!.succeeded();
    expect(await tryBegin(t, 'a', 'login|own')).not.toBeNull();
  });

  it('settling an attempt twice changes nothing more', async () => {
    const t = new CredentialThrottle();
    await failures(
      t,
      'a',
      Array.from({ length: 10 }, (_, i) => `login|u${i}`),
    );
    const attempt = (await tryBegin(t, 'a', 'login|own'))!;
    await attempt.cancelled();
    await attempt.cancelled();
    await attempt.succeeded();
    expect(
      await failures(
        t,
        'a',
        Array.from({ length: 40 }, (_, i) => `login|w${i}`),
      ),
    ).toBe(20);
  });

  it('a flood of other keys frees neither a blocked account nor a blocked address', async () => {
    const t = new CredentialThrottle();
    await failures(t, 'victim', Array<string>(8).fill('login|owner'));
    await failures(
      t,
      'attacker',
      Array.from({ length: 30 }, (_, i) => `login|u${i}`),
    );
    for (let i = 0; i < 12_000; i++) await tryBegin(t, `ip${i}`, 'login|noise');
    expect([await tryBegin(t, 'victim', 'login|owner'), await tryBegin(t, 'attacker', 'login|fresh')]).toEqual([null, null]);
  });
  it('the refusal carries a message code with the minutes to wait, not a sentence fixed in Portuguese (senior review, 02 L1-08)', async () => {
    const t = new CredentialThrottle();
    for (let i = 0; i < ACCOUNT_LIMIT; i++) await tryBegin(t, '10.0.0.1', 'ana@x.test', 1000);
    const error = await t.begin('10.0.0.1', 'ana@x.test', 1000).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getResponse()).toMatchObject({
      messageCode: 'AUTH_TOO_MANY_FAILED_ATTEMPTS',
      messageParams: { minutes: expect.any(Number) },
    });
  });
});
