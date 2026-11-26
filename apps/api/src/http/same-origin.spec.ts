import { describe, expect, it } from 'vitest';
import { isForeignRequest } from './same-origin.middleware';

const lan = { host: '192.168.1.10:8080' };
const check = (headers: Parameters<typeof isForeignRequest>[1], method = 'POST') =>
  isForeignRequest(method, headers, ['http://127.0.0.1:5173']);

describe('same-origin guard (CSRF)', () => {
  it('accepts the ERP itself, over plain HTTP too', () => {
    expect(check({ ...lan, origin: 'http://192.168.1.10:8080' })).toBe(false);
    expect(check({ host: 'erp.casa', origin: 'http://erp.casa' })).toBe(false);
    expect(check({ ...lan, 'sec-fetch-site': 'same-origin' })).toBe(false);
    expect(check({ host: 'api:3333', origin: 'http://127.0.0.1:5173' })).toBe(false);
  });

  it('refuses another service on the same machine, a sibling name, another site and "null"', () => {
    expect(check({ ...lan, origin: 'http://192.168.1.10:9000' })).toBe(true);
    expect(check({ ...lan, origin: 'http://192.168.1.10' })).toBe(true);
    expect(check({ host: 'erp.casa', origin: 'http://outro.casa', 'sec-fetch-site': 'same-site' })).toBe(true);
    expect(check({ ...lan, origin: 'https://mau.example', 'sec-fetch-site': 'cross-site' })).toBe(true);
    expect(check({ ...lan, origin: 'null' })).toBe(true);
    expect(check({ ...lan, 'sec-fetch-site': 'cross-site' })).toBe(true);
    for (const method of ['PATCH', 'PUT', 'DELETE']) expect(check({ ...lan, origin: 'http://mau.example' }, method)).toBe(true);
  });

  it('leaves reads and non-browser clients alone', () => {
    expect(check({ ...lan, origin: 'https://mau.example' }, 'GET')).toBe(false);
    expect(check(lan)).toBe(false);
  });
});
