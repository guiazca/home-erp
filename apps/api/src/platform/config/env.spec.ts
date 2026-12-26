import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './env';

const KEYS = ['NODE_ENV', 'SESSION_SECRET', 'DATABASE_URL', 'API_HOST', 'COOKIE_SECURE', 'TRUST_PROXY'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function base() {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.DATABASE_URL = 'postgresql://u:p@h:5432/d';
  delete process.env.API_HOST;
  delete process.env.COOKIE_SECURE;
  delete process.env.TRUST_PROXY;
}

describe('loadConfig deployment settings', () => {
  it('defaults to loopback, secure cookie only in production', () => {
    base();
    process.env.NODE_ENV = 'production';
    const c = loadConfig();
    expect(c.host).toBe('127.0.0.1');
    expect(c.cookieSecure).toBe(true);
    expect(c.trustProxy).toBe('loopback');
  });

  it('allows plain-HTTP LAN deployments to disable the secure cookie explicitly', () => {
    base();
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SECURE = 'false';
    process.env.API_HOST = '0.0.0.0';
    process.env.TRUST_PROXY = 'loopback,uniquelocal';
    const c = loadConfig();
    expect(c.cookieSecure).toBe(false);
    expect(c.host).toBe('0.0.0.0');
    expect(c.trustProxy).toBe('loopback,uniquelocal');
  });
});

describe('loadConfig NODE_ENV (financial audit, FIN-026)', () => {
  it.each(['prod', 'Production', 'staging', '', undefined])('refuses to start with NODE_ENV=%s', (value) => {
    base();
    if (value === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = value;
    expect(() => loadConfig()).toThrow(/NODE_ENV/);
  });

  it.each(['development', 'test', 'production'])('accepts %s', (value) => {
    base();
    process.env.NODE_ENV = value;
    expect(loadConfig().nodeEnv).toBe(value);
  });
});
