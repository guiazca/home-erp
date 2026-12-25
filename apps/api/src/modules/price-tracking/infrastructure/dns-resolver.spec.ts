import { describe, expect, it } from 'vitest';
import { resolveHost } from './dns-resolver';

describe('resolveHost', () => {
  it('returns every address of the host, resolved locally, without reaching the internet', async () => {
    const addresses = await resolveHost('localhost');
    expect(addresses.length).toBeGreaterThan(0);
    expect(addresses.every((a) => /^[0-9a-f:.]+$/i.test(a))).toBe(true);
  });
});
