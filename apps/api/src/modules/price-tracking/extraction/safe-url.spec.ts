import { describe, expect, it } from 'vitest';
import { isPrivateAddress, validateTargetUrl } from './safe-url';

describe('isPrivateAddress', () => {
  it.each([
    '10.0.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.5.5',
    '172.31.255.255',
    '192.168.1.10',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:10.0.0.1',
    '::ffff:127.0.0.1',
    '0:0:0:0:0:0:0:1',
    '0:0:0:0:0:0:0:0',
    '::7f00:1',
    '0:0:0:0:0:ffff:7f00:1',
    '64:ff9b::a00:1',
    'FC00:0:0:0:0:0:0:1',
  ])('treats %s as private', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111'])('treats %s as public', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe('validateTargetUrl', () => {
  it('accepts a public https product URL', () => {
    expect(validateTargetUrl('https://shop.example.eu/produto/123?ref=abc')).toEqual({
      ok: true,
      url: 'https://shop.example.eu/produto/123?ref=abc',
    });
  });

  it.each([
    ['ftp://shop.example.eu/a', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['https://user:pass@shop.example.eu/a', 'credentials'],
    ['https://shop.example.eu:8443/a', 'port'],
    ['http://localhost/a', 'host'],
    ['http://intranet/a', 'host'],
    ['http://169.254.169.254/latest/meta-data', 'host'],
    ['http://192.168.0.10/a', 'host'],
    ['http://[::1]/a', 'host'],
    ['http://[::7f00:1]/a', 'host'],
    ['http://[::ffff:7f00:1]/a', 'host'],
    ['http://[64:ff9b::a00:1]/a', 'host'],
    ['http://localhost./a', 'host'],
    ['http://intranet.local./a', 'host'],
    ['não é um url', 'invalid'],
  ])('rejects %s (%s)', (raw, reason) => {
    expect(validateTargetUrl(raw)).toEqual({ ok: false, reason });
  });
});
