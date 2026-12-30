import { describe, expect, it } from 'vitest';
import { isPrivateAddress } from './ip-address';

/**
 * The expected answers come from the IANA special-purpose registries, not from the code: each range
 * is checked at its first and last address and just outside both. A wrong answer here would let a
 * link in an e-mail or a product page reach the home network.
 */
const PRIVATE_RANGES: [name: string, before: string | null, first: string, last: string, after: string | null][] = [
  ['0.0.0.0/8', null, '0.0.0.0', '0.255.255.255', '1.0.0.0'],
  ['10.0.0.0/8', '9.255.255.255', '10.0.0.0', '10.255.255.255', '11.0.0.0'],
  ['100.64.0.0/10', '100.63.255.255', '100.64.0.0', '100.127.255.255', '100.128.0.0'],
  ['127.0.0.0/8', '126.255.255.255', '127.0.0.0', '127.255.255.255', '128.0.0.0'],
  ['169.254.0.0/16', '169.253.255.255', '169.254.0.0', '169.254.255.255', '169.255.0.0'],
  ['172.16.0.0/12', '172.15.255.255', '172.16.0.0', '172.31.255.255', '172.32.0.0'],
  ['192.0.0.0/24', '191.255.255.255', '192.0.0.0', '192.0.0.255', '192.0.1.0'],
  ['192.168.0.0/16', '192.167.255.255', '192.168.0.0', '192.168.255.255', '192.169.0.0'],
  ['198.18.0.0/15', '198.17.255.255', '198.18.0.0', '198.19.255.255', '198.20.0.0'],
  ['224.0.0.0 and above', '223.255.255.255', '224.0.0.0', '255.255.255.255', null],
];

describe('isPrivateAddress', () => {
  it.each(PRIVATE_RANGES)('refuses %s, and nothing around it', (_name, before, first, last, after) => {
    expect(isPrivateAddress(first)).toBe(true);
    expect(isPrivateAddress(last)).toBe(true);
    if (before) expect(isPrivateAddress(before)).toBe(false);
    if (after) expect(isPrivateAddress(after)).toBe(false);
  });

  // Same second number as a private range, with another first number.
  it.each(['8.168.1.1', '8.18.0.1', '8.254.1.1', '8.64.0.1', '8.0.0.1'])('accepts the public address %s', (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it.each([
    ['unspecified', '::'],
    ['loopback', '::1'],
    ['loopback written in full', '0:0:0:0:0:0:0:1'],
    ['unique local, first', 'fc00::'],
    ['unique local, last', 'fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['link-local, first', 'fe80::1'],
    ['link-local, last', 'febf::1'],
    ['multicast', 'ff02::1'],
    ['IPv4-mapped', '::ffff:192.168.1.10'],
    ['IPv4-mapped in hexadecimal', '::FFFF:C0A8:010A'],
    ['IPv4-compatible', '::10.0.0.1'],
    ['NAT64', '64:ff9b::127.0.0.1'],
  ])('refuses the IPv6 %s address %s', (_name, address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    '2606:2800:220:1:248:1893:25c8:1946',
    '2001:4860:4860::8888',
    '::ffff:93.184.216.34',
    '64:ff9b::93.184.216.34',
    'fbff::1',
    'fec0::1',
    // Zeros in the middle do not make an address local.
    '2001::1',
    '1::',
  ])('accepts the public IPv6 address %s', (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it.each(['1::2::3', '::ffff:999.1.1.1', '1:2:3', 'fe80::1%eth0', '1:2:3:4:5:6:7:8:9', '1:2:3:4:5:6:7::8', 'g::1'])(
    'refuses an IPv6 address it cannot read, instead of guessing: %s',
    (address) => {
      expect(isPrivateAddress(address)).toBe(true);
    },
  );
});
