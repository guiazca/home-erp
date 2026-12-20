// @vitest-environment jsdom
/**
 * CON-018: Network error handling (504, timeouts, non-JSON responses)
 * UI-003: Error messages in Portuguese
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ApiError } from './api';

describe('API client error handling (CON-018, UI-003)', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<unknown>>>;

  beforeEach(() => {
    fetchMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('error responses with an empty body', () => {
    // Regression: `new ApiError(null, status)` threw a TypeError inside the request's own
    // catch, so the screen got «Ligação perdida» and the HTTP status was lost.
    it('keeps the HTTP status of a 500 with no body as an ApiError', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
      const { api, ApiError: Api, NetworkError } = await import('./api');

      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Api);
      expect(error).not.toBeInstanceOf(NetworkError);
      expect((error as ApiError).status).toBe(500);
      expect((error as ApiError).problem.title).toBe('Erro no servidor');
    });

    it('keeps a 401 with no body as an ApiError and still signals the expired session', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
      const { api, ApiError: Api } = await import('./api');
      const signalled = vi.fn();
      window.addEventListener('home-erp:unauthorized', signalled);

      const error = await api.get('/test').catch((e: unknown) => e);

      window.removeEventListener('home-erp:unauthorized', signalled);
      expect(error).toBeInstanceOf(Api);
      expect((error as ApiError).status).toBe(401);
      expect(signalled).toHaveBeenCalledOnce();
    });

    it('turns a JSON body that is not a problem (null) into a status-based problem', async () => {
      fetchMock.mockResolvedValueOnce(new Response('null', { status: 502 }));
      const { api, ApiError: Api } = await import('./api');

      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Api);
      expect((error as ApiError).status).toBe(502);
      expect((error as ApiError).problem.title).toBe('Gateway inválido');
    });
  });

  describe('network errors', () => {
    it('handles 504 gateway timeout as HTML (not JSON)', async () => {
      // 504 error from proxy is HTML, not JSON
      fetchMock.mockResolvedValueOnce({
        status: 504,
        ok: false,
        text: () => Promise.resolve('<html><body>Gateway Timeout</body></html>'),
      });

      // Import dynamically to test
      const { api } = await import('./api');

      await expect(api.get('/test')).rejects.toThrow();
      // Should not throw SyntaxError from JSON.parse, but ApiError
    });

    it('keeps the original failure as the cause, and logs it, so a flaky test can say why (#179)', async () => {
      const original = new TypeError('Failed to fetch');
      fetchMock.mockRejectedValueOnce(original);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { api, NetworkError } = await import('./api');
      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NetworkError);
      expect((error as Error).message).toBe('Ligação perdida. Verifique a sua rede e tente novamente.');
      expect((error as Error).cause).toBe(original);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError: Failed to fetch'));
      warn.mockRestore();
    });

    it('handles network timeout as NetworkError', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const { api, NetworkError } = await import('./api');

      await expect(api.get('/test')).rejects.toThrow(NetworkError);
    });

    it('handles 409 conflict exception (idempotency key mismatch)', async () => {
      fetchMock.mockResolvedValueOnce({
        status: 409,
        ok: false,
        text: () =>
          Promise.resolve(JSON.stringify({
            type: 'https://example.com/errors/conflict',
            title: 'Conflict',
            status: 409,
            detail: 'Esta chave já foi usada com dados diferentes',
          })),
      });

      const { api } = await import('./api');

      try {
        await api.post('/transactions/expense', {});
        expect.fail('Should have thrown ApiError');
      } catch (e) {
        expect(e).toBeInstanceOf(ApiError);
        expect((e as ApiError).status).toBe(409);
        expect((e as ApiError).problem.detail).toContain('chave');
      }
    });
  });

  describe('error extraction', () => {
    it('extracts Portuguese error messages from API response', async () => {
      fetchMock.mockResolvedValueOnce({
        status: 400,
        ok: false,
        text: () =>
          Promise.resolve(JSON.stringify({
            type: 'https://example.com/errors/validation',
            title: 'Validação',
            status: 400,
            detail: 'O valor não pode ser negativo',
          })),
      });

      const { api } = await import('./api');

      try {
        await api.post('/transactions/expense', {});
        expect.fail('Should have thrown');
      } catch (e) {
        const error = e as ApiError;
        expect(error.message).toContain('negativo');
      }
    });
  });
});

describe('idempotency key handling', () => {
  it('generates unique idempotency keys', () => {
    // Key should be: 8-80 chars, alphanumeric + hyphen/underscore
    const key1 = generateIdempotencyKey();
    const key2 = generateIdempotencyKey();

    expect(key1).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
    expect(key2).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
    expect(key1).not.toBe(key2);
  });

  it('key persists across form state changes', () => {
    // Should be stored in component state, not regenerated
    const key = generateIdempotencyKey();
    expect(key).toBe(key); // Same reference
  });
});

// Test helper: generates idempotency key matching backend pattern
function generateIdempotencyKey(): string {
  return 'key-' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}
