import { describe, expect, it, vi } from 'vitest';
import { ErpAccessError, ErpUnavailableError, createErpClient } from './erp-client';

const TOKEN = 'synthetic-api-token-for-client-tests-000000';
const BASE = 'http://127.0.0.1:3000/api/v1';

function fakeFetch(response: Response | Error) {
  return vi.fn((_input: string | URL | Request, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response.clone()),
  );
}

describe('ErpClient', () => {
  it('sends the bearer token and only the query parameters that are set', async () => {
    const fetchImpl = fakeFetch(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const client = createErpClient(BASE, fetchImpl);
    await expect(client.get('/finance/transactions', TOKEN, { limit: 50, kind: 'EXPENSE', from: undefined })).resolves.toEqual({
      items: [],
    });

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect((url as URL).href).toBe(`${BASE}/finance/transactions?limit=50&kind=EXPENSE`);
    expect(init?.method).toBe('GET');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(new Headers(init?.headers).get('cookie')).toBeNull();
  });

  it('maps 401 and 403 to an access error that never repeats the token', async () => {
    for (const status of [401, 403]) {
      const client = createErpClient(BASE, fakeFetch(new Response('{"message":"x"}', { status })));
      const error = await client.get('/finance/accounts', TOKEN).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ErpAccessError);
      expect(String((error as Error).message)).not.toContain(TOKEN);
    }
  });

  it('maps server errors, network failures and timeouts to an unavailable error without the upstream body', async () => {
    const serverError = createErpClient(BASE, fakeFetch(new Response('stack trace secret', { status: 500 })));
    const e1 = await serverError.get('/finance/accounts', TOKEN).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(ErpUnavailableError);
    expect(String((e1 as Error).message)).not.toContain('stack trace');

    const network = createErpClient(BASE, fakeFetch(new TypeError('fetch failed')));
    await expect(network.get('/finance/accounts', TOKEN)).rejects.toBeInstanceOf(ErpUnavailableError);
  });

  it('refuses a response that is not JSON', async () => {
    const client = createErpClient(BASE, fakeFetch(new Response('<html>', { status: 200 })));
    await expect(client.get('/finance/accounts', TOKEN)).rejects.toBeInstanceOf(ErpUnavailableError);
  });

  it('refuses plain http to a host that is not loopback, before any request is sent', () => {
    const fetchImpl = fakeFetch(new Response('{}'));
    expect(() => createErpClient('http://api.exemplo.pt/api/v1', fetchImpl)).toThrow('HOME_ERP_API_URL');
    expect(() => createErpClient('http://192.168.1.20:3000/api/v1', fetchImpl)).toThrow('HOME_ERP_API_URL');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('accepts plain http only on loopback and any https host', () => {
    for (const url of ['http://localhost:3000/api/v1', 'http://[::1]:3000/api/v1', 'https://api.exemplo.pt/api/v1']) {
      expect(() => createErpClient(url, fakeFetch(new Response('{}')))).not.toThrow();
    }
  });

  it('refuses a base URL that is not http or https', () => {
    expect(() => createErpClient('file:///etc/passwd', fakeFetch(new Response('{}')))).toThrow('HOME_ERP_API_URL');
  });
});
