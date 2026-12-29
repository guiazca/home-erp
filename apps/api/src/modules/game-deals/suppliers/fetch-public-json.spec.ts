import { describe, expect, it, vi } from 'vitest';
import { createPublicJsonFetcher } from './fetch-public-json';

const URL = 'https://store.example.test/free';

describe('createPublicJsonFetcher', () => {
  it('returns the parsed body, says what it is and follows no redirect', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"a":"é"}'));

    await expect(createPublicJsonFetcher(fetchImpl)(URL)).resolves.toEqual({ a: 'é' });

    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init?.headers).get('user-agent')).toContain('HomeERP');
  });

  it.each([
    ['a refusal', () => new Response('{}', { status: 403 })],
    ['a page that is not JSON', () => new Response('<html>')],
    ['a body over the limit', () => new Response(new Uint8Array(5 * 1024 * 1024 + 1))],
  ])('rejects %s', async (_case, answer) => {
    await expect(createPublicJsonFetcher(() => Promise.resolve(answer()))(URL)).rejects.toThrow();
  });
});
